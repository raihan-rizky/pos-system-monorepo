import { randomUUID } from "node:crypto";
import { db } from "@pos/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { activityNotifier } from "../server/listener";
import { listTransactionActivities } from "../server/read";
import { recordTransactionActivity } from "../server/record";

describe.runIf(process.env.RUN_TRANSACTION_ACTIVITY_POSTGRES === "1")("Aktivitas dengan PostgreSQL", () => {
  const suffix = randomUUID();
  const store = "activity-a-" + suffix;
  const secondStore = "activity-b-" + suffix;
  const account = "activity-user-" + suffix;
  const invoice = "activity-invoice-" + suffix;
  const product = "activity-product-" + suffix;
  const category = "activity-category-" + suffix;

  beforeAll(async () => {
    await db.store.createMany({ data: [{ id: store, name: "Toko uji A" }, { id: secondStore, name: "Toko uji B" }] });
    await db.user.create({ data: { id: account, storeId: store, name: "Kasir uji", username: account, role: "OWNER" } });
    await db.category.create({ data: { id: category, name: category } });
    await db.product.create({ data: { id: product, name: "Barang uji", sku: product, price: 20_000, categoryId: category, storeId: store } });
    await db.transaction.create({ data: { id: invoice, storeId: store, invoiceNumber: invoice, subtotal: 20_000, total: 20_000 } });
  });

  afterAll(async () => {
    await db.productionActivityLog.deleteMany({ where: { storeId: store } });
    await db.transactionLifecycleAudit.deleteMany({ where: { storeId: store } });
    await db.inventoryLog.deleteMany({ where: { productId: product } });
    await db.transaction.deleteMany({ where: { id: invoice } });
    await db.product.deleteMany({ where: { id: product } });
    await db.category.deleteMany({ where: { id: category } });
    await db.user.deleteMany({ where: { id: account } });
    await db.store.deleteMany({ where: { id: { in: [store, secondStore] } } });
  });

  it("mencatat event eksplisit dan jurnal, mengirim notifikasi setelah commit, lalu mempertahankan timeline invoice terhapus", async () => {
    const heard = vi.fn();
    const otherHeard = vi.fn();
    const unsubscribe = activityNotifier.subscribe(store, heard);
    const unsubscribeOther = activityNotifier.subscribe(secondStore, otherHeard);
    try {
      await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1), { timeout: 5_000 });
      expect(otherHeard).toHaveBeenCalledTimes(1);
      expect((await listTransactionActivities(store, { limit: 25 })).data).toEqual([]);

      const event = {
        storeId: store,
        transactionId: invoice,
        invoiceNumber: invoice,
        source: "payment" as const,
        kind: "payment.settled",
        label: "Pembayaran dilunasi",
        actor: { id: account, name: "Kasir uji" },
        eventKey: "payment-1",
      };
      await expect(db.$transaction(async (tx) => {
        await recordTransactionActivity(tx, event);
        expect(heard).toHaveBeenCalledTimes(1);
        throw new Error("dibatalkan");
      }, { timeout: 30_000 })).rejects.toThrow("dibatalkan");
      expect(await db.transactionActivity.count({ where: { storeId: store } })).toBe(0);

      await db.$transaction(async (tx) => {
        await recordTransactionActivity(tx, event);
        await recordTransactionActivity(tx, event);
        await tx.productionActivityLog.create({
          data: { storeId: store, transactionId: invoice, actorRole: "OWNER", actorId: account, actorName: "Kasir uji",
            fromStatus: "PRINTING", toStatus: "READY_PICKUP" },
        });
        await tx.invoiceDateChangeLog.create({
          data: { storeId: store, transactionId: invoice, actorRole: "OWNER", actorId: account, actorName: "Kasir uji",
            oldInvoiceDate: new Date("2026-11-26T17:00:00Z"), newInvoiceDate: new Date("2026-11-27T17:00:00Z"),
            oldDocumentNumber: "INV-LAMA-" + suffix, newDocumentNumber: invoice, reason: "Koreksi uji" },
        });
        const shipment = await tx.suratJalan.create({
          data: { storeId: store, transactionId: invoice, number: "SJ-" + suffix, recipientName: "Penerima uji",
            sequence: 1, requestedById: account, requestedByName: "Kasir uji" },
        });
        await tx.suratJalan.update({ where: { id: shipment.id }, data: { status: "CONFIRMED", approvedById: account } });
        const stock = await tx.inventoryLog.create({
          data: { productId: product, transactionId: invoice, type: "OUT", quantity: 1, createdBy: account },
        });
        await tx.inventoryLogVerification.create({
          data: { inventoryLogId: stock.id, storeId: store, status: "VERIFIED", verifiedBy: account },
        });
        await tx.inventoryLog.create({ data: { productId: product, type: "OUT", quantity: 1 } });
        expect(heard).toHaveBeenCalledTimes(1);
      }, { timeout: 30_000 });
      await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2), { timeout: 5_000 });
      expect(otherHeard).toHaveBeenCalledTimes(1);
      const timeline = await listTransactionActivities(store, { limit: 25 }, { transactionId: invoice });
      expect(timeline.data.map(({ kind }) => kind).sort()).toEqual([
        "dispatch.confirmed", "dispatch.created", "document.invoice-date", "payment.settled",
        "production.status-changed", "stock.moved.out", "stock.verified",
      ]);
      expect((await listTransactionActivities(store, { limit: 25, search: "INV-LAMA-" + suffix })).data)
        .toMatchObject([{ kind: "document.invoice-date" }]);

      await db.$transaction(async (tx) => {
        await tx.transactionLifecycleAudit.create({
          data: { storeId: store, transactionId: invoice, invoiceNumber: invoice, action: "DELETE",
            previousStatus: "COMPLETED", actorRole: "OWNER", actorName: "Kasir uji",
            snapshot: { financialReversal: { amountPaid: 20_000, debtRemoved: 0 } } },
        });
        await tx.inventoryLog.updateMany({ where: { transactionId: invoice }, data: { transactionId: null } });
        await tx.suratJalan.deleteMany({ where: { storeId: store, transactionId: invoice } });
        await tx.transaction.delete({ where: { id: invoice } });
      }, { timeout: 30_000 });
      const deletedTimeline = await listTransactionActivities(store, { limit: 25 }, { transactionId: invoice });
      expect(deletedTimeline.data.map(({ kind }) => kind)).toEqual(expect.arrayContaining([
        "transaction.deleted", "dispatch.deleted", "payment.balance-adjusted",
      ]));
      expect(deletedTimeline.data).toHaveLength(10);
      expect((await listTransactionActivities(secondStore, { limit: 25 }, { transactionId: invoice })).data).toEqual([]);
    } finally {
      unsubscribe();
      unsubscribeOther();
    }
  }, 60_000);

  it("menghapus log terpadu yang kedaluwarsa tanpa menyentuh jurnal asal", async () => {
    await db.transactionActivity.create({
      data: { storeId: store, transactionId: invoice, source: "transaction", kind: "expired",
        label: "Uji kedaluwarsa", actorName: "Sistem", occurredAt: new Date("2026-01-01T00:00:00Z"),
        activityDay: "2026-01-01", expiresAt: new Date("2026-03-01T00:00:00Z") },
    });
    const before = await db.transactionLifecycleAudit.count({ where: { storeId: store } });
    expect((await listTransactionActivities(store, { limit: 25 })).data.map(({ kind }) => kind)).not.toContain("expired");
    const [{ removed }] = await db.$queryRaw<{ removed: number }[]>`SELECT public.pos_purge_transaction_activities() AS removed`;
    expect(removed).toBeGreaterThan(0);
    expect(await db.transactionActivity.count({ where: { storeId: store, kind: "expired" } })).toBe(0);
    expect(await db.transactionLifecycleAudit.count({ where: { storeId: store } })).toBe(before);
  });
});
