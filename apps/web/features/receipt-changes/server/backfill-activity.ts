import type { Prisma } from "@pos/db";
import { recordTransactionActivities, type TransactionActivityInput } from "../../transaction-activity/server/record";
import { activityExpiresAt } from "../../transaction-activity/server/retention";
import { describeReceiptChange } from "../lib/receipt-change-description";
import type { ReceiptChangeSnapshot } from "../types";

export type ReceiptActivityBackfillClient = Pick<Prisma.TransactionClient, "transactionReceiptChange" | "transactionActivity">;
export type ReceiptActivityBackfillOptions = {
  apply?: boolean;
  now?: Date;
  storeId?: string;
  batchSize?: number;
  maxBatches?: number;
  afterId?: string;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validSnapshot(value: unknown): value is ReceiptChangeSnapshot {
  if (!record(value) || typeof value.invoiceDate !== "string" || !Number.isFinite(Date.parse(value.invoiceDate))) return false;
  if (!["status", "paymentMethod", "taxMethod"].every(key => typeof value[key] === "string")) return false;
  if (!["subtotal", "discount", "tax", "total", "amountPaid", "change"].every(key => finite(value[key]))) return false;
  if (!(value.taxRate === null || finite(value.taxRate))) return false;
  if (!["invoiceNumber", "customerId", "customerName", "salespersonId", "salesName", "note"].every(key => value[key] == null || typeof value[key] === "string")) return false;
  if (!["payments", "debtPayments"].every(key => Array.isArray(value[key]) && value[key].every(payment => record(payment) && typeof payment.method === "string" && finite(payment.amount)))) return false;
  return Array.isArray(value.items) && value.items.every(item => record(item) && typeof item.productName === "string" && typeof item.unit === "string"
    && ["quantity", "unitPrice", "appliedUnitPrice", "discount", "subtotal"].every(key => finite(item[key])));
}

export async function backfillReceiptChangeActivities(client: ReceiptActivityBackfillClient, options: ReceiptActivityBackfillOptions = {}) {
  const { now = new Date(), batchSize = 200, maxBatches = 50, apply = false, storeId } = options;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000 || !Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 1000) {
    throw new RangeError("Ukuran batch dan jumlah batch harus antara 1 dan 1000.");
  }
  if (!Number.isFinite(now.getTime()) || (options.afterId && !/^[\w-]{1,120}$/.test(options.afterId))) throw new TypeError("Waktu atau cursor backfill tidak valid.");
  const local = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const earliest = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 2, 1) - 7 * 60 * 60 * 1000);
  const result = { scanned: 0, eligible: 0, attempted: 0, expired: 0, invalid: 0, nextCursor: null as string | null, complete: false };
  let cursor = options.afterId;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const rows = await client.transactionReceiptChange.findMany({
      where: { storeId, createdAt: { gte: earliest, lte: now }, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" }, take: batchSize,
      select: { id: true, storeId: true, transactionId: true, actorId: true, actorName: true, before: true, after: true, createdAt: true },
    });
    const inputs: TransactionActivityInput[] = [];
    for (const row of rows) {
      result.scanned += 1;
      if (activityExpiresAt(row.createdAt) <= now) { result.expired += 1; continue; }
      if (!validSnapshot(row.before) || !validSnapshot(row.after)) { result.invalid += 1; continue; }
      let description: ReturnType<typeof describeReceiptChange>;
      try { description = describeReceiptChange(row.before, row.after); }
      catch { result.invalid += 1; continue; }
      inputs.push({
        storeId: row.storeId, transactionId: row.transactionId,
        invoiceNumber: row.after.invoiceNumber ?? row.before.invoiceNumber,
        actor: { id: row.actorId, name: row.actorName?.trim() || "Pengguna" },
        source: "receipt_change", kind: "receipt.changed", label: "Nota diperbarui",
        summary: description.summary || "Rincian nota", previousValue: row.before.invoiceNumber, nextValue: row.after.invoiceNumber,
        eventKey: `receipt-change:${row.id}`, occurredAt: row.createdAt,
        receiptChangeId: row.id, receiptChangeSections: description.sections.length ? description.sections : ["document"],
        receiptTotalBefore: description.totalBefore, receiptTotalAfter: description.totalAfter,
      });
    }
    result.eligible += inputs.length;
    if (apply && inputs.length) {
      await recordTransactionActivities(client, inputs);
      result.attempted += inputs.length;
    }
    if (rows.length < batchSize) { result.complete = true; result.nextCursor = null; return result; }
    cursor = rows[rows.length - 1].id;
    result.nextCursor = cursor;
  }
  return result;
}
