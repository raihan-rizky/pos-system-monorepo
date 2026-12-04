import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { db } from "@pos/db";
import { reconcileDueGiro } from "../giro-due-reconciliation";
import { loadRecognizedExpenses } from "../recognized-finance";
import { permitSystemPayablePayment } from "../payable-system-payment";

const date = (day: string) => new Date(`${day}T00:00:00Z`);
const enabled = process.env.POS_GIRO_DUE_INTEGRATION === "1";
afterAll(async () => { if (enabled) await db.$disconnect(); });

it.skipIf(!enabled)("reconciles only the moved Giro at its new due date, with no duplicates under concurrency", async () => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/giro_due_test") {
    throw new Error("Gunakan database pengujian Giro sementara.");
  }
  const store = await db.store.create({ data: { name: "Giro uji" } });
  const other = await db.store.create({ data: { name: "Toko lain" } });
  const user = await db.user.create({ data: { username: randomUUID(), name: "Penguji Giro", storeId: store.id } });
  const request = await db.shoppingRequest.create({ data: { storeId: store.id, number: "DB-1", name: "Pembelian", sequence: 1, status: "APPROVED" } });
  const purchase = await db.goodsPurchase.create({ data: { storeId: store.id, shoppingRequestId: request.id, number: "PB-1",
    sequence: 1, supplierNameSnapshot: "Supplier", status: "APPROVED", totalAmount: 1400, createdById: user.id,
    paymentMethod: null, paymentDueDate: date("2026-12-07"), initialTransferAmount: 400, initialTransferPaidAt: date("2026-11-10") } });
  const schedule = await db.goodsPurchasePayment.create({ data: { goodsPurchaseId: purchase.id, method: "GIRO",
    amount: 1000, dueDate: date("2026-12-07") } });
  await db.goodsPurchasePayment.create({ data: { goodsPurchaseId: purchase.id, method: "TRANSFER", amount: 400 } });
  const payable = await db.supplierPayable.create({ data: { id: randomUUID(), storeId: store.id, goodsPurchaseId: purchase.id,
    supplierName: "Supplier", amount: 1400, debtDate: date("2026-11-10"), dueDate: date("2026-12-07"),
    giroHistoryVerifiedAt: date("2026-11-10"), createdById: user.id } });
  await db.expense.create({ data: { storeId: store.id, recordedById: user.id, goodsPurchaseId: purchase.id, applicantName: "Supplier",
    category: "SUPPLIES", amount: 1400, occurredAt: date("2026-11-10") } });
  await db.$transaction(async tx => {
    await permitSystemPayablePayment(tx);
    await tx.supplierPayablePayment.create({ data: { id: randomUUID(), payableId: payable.id, amount: 250,
      paidAt: date("2026-11-20"), createdById: user.id } });
  });
  await db.goodsPurchasePayment.update({ where: { id: schedule.id }, data: { dueDate: date("2027-01-09") } });
  await reconcileDueGiro(store.id, date("2026-12-31"));
  await reconcileDueGiro(other.id, date("2027-01-10"));
  expect(await db.supplierPayablePayment.count({ where: { payableId: payable.id, origin: "AUTO" } })).toBe(0);

  const now = new Date("2027-01-08T17:00:00Z");
  await Promise.all([reconcileDueGiro(store.id, now), reconcileDueGiro(store.id, now)]);
  const automatic = await db.supplierPayablePayment.findMany({ where: { payableId: payable.id, origin: "AUTO" } });
  expect(automatic.map(row => [Number(row.amount), row.paidAt.toISOString()])).toEqual([[750, "2027-01-09T00:00:00.000Z"]]);

  const [november, december, january] = await Promise.all(
    ["2026-11", "2026-12", "2027-01"].map(month => loadRecognizedExpenses(store.id, month, now)),
  );
  expect(november.rows.map(row => row.netAmount)).toEqual([400]);
  expect(december.rows).toEqual([]);
  expect(january.rows.reduce((sum, row) => sum + row.netAmount, 0)).toBe(1000);
}, 30_000);

it.skipIf(!enabled)("settles the outstanding backdated Giro once at the updated due date", async () => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/giro_due_test") {
    throw new Error("Gunakan database pengujian Giro sementara.");
  }
  const store = await db.store.create({ data: { name: "Belanja terdahulu uji" } });
  const user = await db.user.create({ data: { username: randomUUID(), name: "Penguji Giro", storeId: store.id } });
  const purchase = await db.backdatedPurchase.create({ data: {
    storeId: store.id, createdById: user.id, purchaseDate: date("2026-11-01"), dueDate: date("2026-12-07"),
    paymentMethod: "GIRO", reference: "BD-01", requestId: randomUUID(), requestFingerprint: "fixture", amount: 1000,
    payments: { create: { amount: 200, paidAt: date("2026-11-10"), requestId: randomUUID(), createdById: user.id } },
  } });
  await db.backdatedPurchase.update({ where: { id: purchase.id }, data: { dueDate: date("2027-01-09") } });
  await reconcileDueGiro(store.id, date("2026-12-31"));
  expect(await db.backdatedPurchasePayment.count({ where: { purchaseId: purchase.id } })).toBe(1);
  await reconcileDueGiro(store.id, date("2027-01-10"));
  await reconcileDueGiro(store.id, date("2027-01-10"));
  const payments = await db.backdatedPurchasePayment.findMany({ where: { purchaseId: purchase.id }, orderBy: { paidAt: "asc" } });
  expect(payments.map(row => [Number(row.amount), row.paidAt.toISOString()])).toEqual([
    [200, "2026-11-10T00:00:00.000Z"], [800, "2027-01-09T00:00:00.000Z"],
  ]);
  const expenses = await db.expense.findMany({ where: { storeId: store.id, deletedAt: null }, orderBy: { occurredAt: "asc" } });
  expect(expenses.map(row => [Number(row.amount), row.occurredAt.toISOString()])).toEqual([
    [200, "2026-11-09T17:00:00.000Z"], [800, "2027-01-08T17:00:00.000Z"],
  ]);
}, 30_000);
