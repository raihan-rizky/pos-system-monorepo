import { describe, expect, it } from "vitest";
import type { Prisma } from "@pos/db";
import { captureReceiptSnapshot, recordReceiptChange, shouldRecordReceiptChange } from "../server/receipt-change-audit";
import { receiptSnapshot } from "./receipt-change-fixture";

function auditFixture() {
  const recordedAt = new Date("2026-12-11T17:01:00Z");
  const state = {
    row: { ...receiptSnapshot, invoiceDate: new Date(receiptSnapshot.invoiceDate),
      items: receiptSnapshot.items.map(item => ({ ...item, product: { unit: item.unit } })),
      debtPaymentLogs: [],
    },
    audits: [] as Record<string, any>[],
    activities: [] as Record<string, any>[],
    notifications: [] as Record<string, any>[],
    failActivity: false,
  };
  const tx = {
    transaction: { findFirstOrThrow: async () => structuredClone(state.row) },
    transactionReceiptChange: { create: async ({ data }: any) => {
      state.audits.push(data);
      return { id: "revision-exact", createdAt: recordedAt };
    } },
    transactionActivity: { createMany: async ({ data }: any) => {
      if (state.failActivity) throw new Error("activity unavailable");
      state.activities.push(...data);
      return { count: data.length };
    } },
    user: { findMany: async () => [{ id: "owner" }] },
    notification: { createMany: async ({ data }: any) => {
      state.notifications.push(...data);
      return { count: data.length };
    } },
  } as unknown as Prisma.TransactionClient;
  return { tx, state, recordedAt };
}

describe("integrasi audit dan aktivitas nota", () => {
  it.each(["OWNER", "ADMIN", "CASHIER", "SALES", "INVENTORY"])("mencatat %s yang sudah lolos izin endpoint asal", role => {
    expect(shouldRecordReceiptChange({ id: "user", role }, "COMPLETED")).toBe(true);
    expect(shouldRecordReceiptChange({ id: "user", role }, "DP")).toBe(true);
  });

  it("tidak mengarang pengguna untuk proses otomatis atau nota draf", () => {
    expect(shouldRecordReceiptChange({ id: "", role: "OWNER" }, "COMPLETED")).toBe(false);
    expect(shouldRecordReceiptChange({ id: "system-process" }, "COMPLETED")).toBe(false);
    expect(shouldRecordReceiptChange({ id: "user", role: "OWNER" }, "DRAFT")).toBe(false);
  });

  it("menautkan aktivitas ke ID dan waktu audit yang sama tanpa notifikasi Owner untuk edit Owner", async () => {
    const { tx, state, recordedAt } = auditFixture();
    const before = await captureReceiptSnapshot(tx, "store-a", "tx-a");
    state.row.note = "Dikirim Sabtu";
    await recordReceiptChange(tx, { storeId: "store-a", transactionId: "tx-a", actor: { id: "owner", role: "OWNER" }, before });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0].actorName).toBe("Pengguna");
    expect(state.activities).toEqual([expect.objectContaining({
      storeId: "store-a", transactionId: "tx-a", receiptChangeId: "revision-exact",
      eventKey: "receipt-change:revision-exact", source: "receipt_change", kind: "receipt.changed",
      receiptChangeSections: ["note"], receiptTotalBefore: 40000, receiptTotalAfter: 40000,
      occurredAt: recordedAt, activityDay: "2026-12-12", expiresAt: new Date("2027-02-11T17:01:00Z"),
    })]);
    expect(state.notifications).toHaveLength(0);
  });

  it("mempertahankan notifikasi khusus perubahan Sales", async () => {
    const { tx, state } = auditFixture();
    const before = await captureReceiptSnapshot(tx, "store-a", "tx-a");
    state.row.note = "Dikirim Sabtu";
    await recordReceiptChange(tx, { storeId: "store-a", transactionId: "tx-a", actor: { id: "sales", role: "SALES", name: "Naya" }, before });
    expect(state.activities).toHaveLength(1);
    expect(state.notifications).toEqual([expect.objectContaining({
      eventName: "transaction.receipt_changed_by_sales", tag: "revision-exact",
      url: "/history/receipt-changes/tx-a?change=revision-exact",
    })]);
  });

  it("tidak menulis audit atau aktivitas saat isi tidak berubah", async () => {
    const { tx, state } = auditFixture();
    const before = await captureReceiptSnapshot(tx, "store-a", "tx-a");
    await recordReceiptChange(tx, { storeId: "store-a", transactionId: "tx-a", actor: { id: "owner", role: "OWNER" }, before });
    expect(state.audits).toHaveLength(0);
    expect(state.activities).toHaveLength(0);
  });

  it("meneruskan kegagalan aktivitas supaya transaksi pemanggil melakukan rollback", async () => {
    const { tx, state } = auditFixture();
    const before = await captureReceiptSnapshot(tx, "store-a", "tx-a");
    state.row.note = "Koreksi";
    state.failActivity = true;
    await expect(recordReceiptChange(tx, {
      storeId: "store-a", transactionId: "tx-a", actor: { id: "owner", role: "OWNER" }, before,
    })).rejects.toThrow("activity unavailable");
  });
});
