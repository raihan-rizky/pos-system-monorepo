import { randomUUID } from "node:crypto";
import { Prisma } from "@pos/db";
import { calculateReceivedPurchaseTotal } from "./received-quantity-repository";
import { applyCorrectionFinance } from "./shopping-request-correction-finance";
import { loadCorrectionPaymentState } from "./shopping-request-correction-payment-state";
import { prepareCorrectionRecordedPayments } from "./shopping-request-correction-recorded-payments";
import { nextShoppingCorrectionAuditDate } from "./shopping-request-correction-audit";
import { resizeCorrectionSchedule } from "./shopping-request-correction-schedule";

export async function refreshReceivedPurchaseTotal(
  tx: Prisma.TransactionClient,
  input: { storeId: string; purchaseId: string },
): Promise<void> {
  const purchase = await tx.goodsPurchase.findFirst({
    where: { id: input.purchaseId, storeId: input.storeId, status: "APPROVED" },
    select: {
      id: true,
      shoppingRequestId: true,
      totalBasis: true, totalAmount: true, createdById: true,
      paymentMethod: true, followPaymentSchedule: true,
      payments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, method: true, amount: true, dueDate: true, transferPaidAt: true, note: true } },
      expense: { select: { id: true, storeId: true, deletedAt: true } },
      shoppingRequest: { select: { expense: { select: { id: true, storeId: true, deletedAt: true } } } },
      supplierPayable: { select: { id: true, storeId: true,
        creditApplications: { where: { storeId: input.storeId, releasedAt: null }, select: { amount: true } },
      } },
    },
  });
  if (!purchase) throw new Error("Pembelian tidak tersedia.");
  const audits = await tx.shoppingRequestCorrection.findMany({
    where: { storeId: input.storeId, shoppingRequestId: purchase.shoppingRequestId },
    select: { afterSnapshot: true },
  });
  if (!audits.length) {
    if (purchase.totalBasis === "ORDERED") return;
    throw new Error("Riwayat koreksi pembayaran tidak tersedia. Periksa pembelian secara manual.");
  }
  if (purchase.totalBasis === "ORDERED" && audits.every(({ afterSnapshot }) =>
    afterSnapshot && typeof afterSnapshot === "object" && !Array.isArray(afterSnapshot) &&
    (afterSnapshot.kind === "PAYMENT_ONLY" || afterSnapshot.preservePurchaseTotal === true))) return;
  if (purchase.totalBasis === "ORDERED") {
    const received = await tx.inventoryInboundReceipt.count({ where: { goodsPurchaseId: purchase.id, storeId: input.storeId, status: "APPROVED" } });
    if (!received) return;
  }

  // Locks the expense and payable and validates the saved source/allocation snapshot
  // before the expense amount can change.
  const paymentState = await loadCorrectionPaymentState(tx, input);
  if (purchase.totalBasis === "ORDERED") await tx.goodsPurchase.update({ where: { id: purchase.id }, data: { totalBasis: "RECEIVED" } });
  const { receivedTotal } = await calculateReceivedPurchaseTotal(tx, input);
  const expense = purchase.expense ?? purchase.shoppingRequest.expense;
  if ((!expense && receivedTotal !== "0.00") || (expense && (expense.deletedAt || expense.storeId !== input.storeId))) {
    throw new Error("Pengeluaran pembelian tidak tersedia di toko ini.");
  }
  if (purchase.supplierPayable && purchase.supplierPayable.storeId !== input.storeId) {
    throw new Error("Utang pembelian tidak tersedia di toko ini.");
  }
  if (expense && purchase.paymentMethod === "GIRO" && !purchase.supplierPayable) {
    throw new Error("Utang Giro tidak tersedia. Periksa pembayaran secara manual.");
  }

  const previousSchedule = purchase.payments.map(row => ({
    method: row.method, amount: row.amount.toFixed(2), dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null, note: row.note,
    ...(row.transferPaidAt ? { transferPaidAt: row.transferPaidAt.toISOString().slice(0, 10) } : {}),
  }));
  const schedule = resizeCorrectionSchedule(previousSchedule, receivedTotal);
  const scheduleChanged = JSON.stringify(previousSchedule) !== JSON.stringify(schedule);
  const synchronize = scheduleChanged && purchase.followPaymentSchedule;
  if (synchronize) {
    const paymentKey = "receipt-schedule:" + randomUUID();
    const credit = purchase.supplierPayable?.creditApplications.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
    const plan = prepareCorrectionRecordedPayments({
      purchaseId: purchase.id, paymentKey, total: receivedTotal, current: paymentState, schedule,
      payment: { method: purchase.paymentMethod, dueDate: null, followSchedule: true, allocations: paymentState.allocations, corrections: [] },
      supplierCredit: credit?.toFixed(2),
    });
    const audit = await tx.shoppingRequestCorrection.create({
      data: {
        storeId: input.storeId, shoppingRequestId: purchase.shoppingRequestId, actorId: purchase.createdById, actorName: "Sistem",
        reason: "Jadwal pembayaran disesuaikan setelah perubahan penerimaan barang.",
        idempotencyKey: paymentKey, requestFingerprint: paymentKey,
        createdAt: await nextShoppingCorrectionAuditDate(tx, { storeId: input.storeId, requestId: purchase.shoppingRequestId }),
        beforeSnapshot: { payment: { ...paymentState, schedule: previousSchedule } },
        afterSnapshot: {
          kind: "PAYMENT_ONLY", data: { payment: { corrections: plan.corrections } },
          paymentSnapshot: { sources: plan.paymentPlan.sources, allocations: plan.paymentPlan.allocations },
        },
        preview: {
          version: paymentKey, stock: [], oldTotal: purchase.totalAmount.toFixed(2), newTotal: receivedTotal,
          paid: plan.paymentPlan.paid, overpaid: "0.00",
          affectedDates: [...new Set([...plan.corrections, ...plan.recordedPayments].map(row => row.paidAt))].sort(),
          changes: [
            { field: "pembayaran.jadwal", before: previousSchedule, after: plan.schedule },
            { field: "pembayaran.rincian", before: paymentState.sources, after: plan.paymentPlan.sources },
          ],
        },
      },
      select: { id: true },
    });
    await applyCorrectionFinance(tx, {
      storeId: input.storeId, purchaseId: purchase.id, actorId: purchase.createdById, correctionId: audit.id,
      lines: [], receivedTotal, totalBasis: "RECEIVED",
      schedule: plan.schedule, method: purchase.paymentMethod, dueDate: null,
      allocations: plan.paymentPlan.allocations, corrections: plan.corrections, recordedPayments: plan.recordedPayments,
    });
  } else {
    for (const [index, row] of schedule.entries()) {
      await tx.goodsPurchasePayment.update({ where: { id: purchase.payments[index].id }, data: { amount: row.amount } });
    }
  }
  if (scheduleChanged) {
    const receipt = await tx.inventoryInboundReceipt.findFirst({ where: { goodsPurchaseId: purchase.id, storeId: input.storeId, status: "APPROVED", stockBundleId: { not: null } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { stockBundle: { select: { id: true, summary: true } } } });
    if (receipt?.stockBundle) {
      const summary = receipt.stockBundle.summary && typeof receipt.stockBundle.summary === "object" && !Array.isArray(receipt.stockBundle.summary) ? receipt.stockBundle.summary : {};
      await tx.batchOperation.update({ where: { id: receipt.stockBundle.id }, data: { summary: { ...summary, paymentScheduleAdjustment: { policy: "LATEST_GIRO_FIRST", before: previousSchedule, after: schedule } } } });
    }
  }
  if (synchronize) return;
  await tx.goodsPurchase.update({ where: { id: purchase.id }, data: { totalAmount: receivedTotal } });
  if (expense) {
    const updatedExpense = await tx.expense.updateMany({ where: { id: expense.id, storeId: input.storeId, deletedAt: null }, data: { amount: receivedTotal } });
    if (updatedExpense.count !== 1) throw new Error("Pengeluaran pembelian berubah. Muat ulang dan coba lagi.");
  }
  if (purchase.supplierPayable) {
    const updatedPayable = await tx.supplierPayable.updateMany({ where: { id: purchase.supplierPayable.id, storeId: input.storeId, goodsPurchaseId: purchase.id }, data: { amount: receivedTotal } });
    if (updatedPayable.count !== 1) throw new Error("Utang pembelian berubah. Muat ulang dan coba lagi.");
  }
}
