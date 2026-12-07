import { Prisma } from "@pos/db";
import { randomUUID } from "node:crypto";
import {
  calculateCorrectionTotal,
  planCorrectionPayments,
  summarizeCorrectionPayment,
  type CorrectionPaymentAllocation,
  type CorrectionPaymentSource,
} from "../helpers/shopping-request-correction";
import { loadCorrectionPaymentState } from "./shopping-request-correction-payment-state";
import { readCorrectionPaymentSnapshot } from "./shopping-request-correction-payment-snapshot";
import { resolveCorrectionSchedule } from "./shopping-request-correction-schedule";
import type { CorrectionPaymentSchedule } from "../types/shopping-request-correction";
import { recordedPaymentSources, type NewRecordedPayment } from "./shopping-request-correction-recorded-payments";
import { permitSystemPayablePayment } from "@/features/keuangan/services/payable-system-payment";

export type CorrectedFinanceLine = {
  receivedQty: number;
  unitPrice: string;
};

export type CorrectedPurchaseFinance = {
  newTotal: string;
  paid: string;
  remaining: string;
  overpaid: string;
};

/**
 * Calculates the financial view of a corrected purchase without mutating the
 * payment source. The caller persists the source audit before updating the
 * purchase, expense, or payable rows.
 */
export function calculateCorrectedPurchaseFinance(
  lines: CorrectedFinanceLine[],
  paid: string,
): CorrectedPurchaseFinance {
  const newTotal = calculateCorrectionTotal(lines);
  const summary = summarizeCorrectionPayment(newTotal, paid);
  return {
    newTotal,
    paid: new Prisma.Decimal(paid).toFixed(2),
    ...summary,
  };
}

export function buildCorrectionFinancePlan(input: {
  oldTotal: string;
  lines: CorrectedFinanceLine[];
  sources: CorrectionPaymentSource[];
  allocations: CorrectionPaymentAllocation[];
  corrections: CorrectionPaymentSource[];
}) {
  const payments = planCorrectionPayments(input.sources, input.allocations, input.corrections);
  const finance = calculateCorrectedPurchaseFinance(input.lines, payments.paid);
  return {
    oldTotal: new Prisma.Decimal(input.oldTotal).toFixed(2),
    ...finance,
    byMethod: payments.byMethod,
    paymentSnapshot: { sources: payments.sources, allocations: payments.allocations },
  };
}

export async function applyCorrectionFinance(tx: Prisma.TransactionClient, input: {
  storeId: string;
  purchaseId: string;
  correctionId: string;
  actorId: string;
  lines: CorrectedFinanceLine[];
  allocations: CorrectionPaymentAllocation[];
  corrections: CorrectionPaymentSource[];
  method: "TRANSFER" | "GIRO" | null;
  schedule?: CorrectionPaymentSchedule[];
  followSchedule?: boolean;
  recordedPayments?: NewRecordedPayment[];
  totalBasis?: "ORDERED" | "RECEIVED";
  preservePurchaseTotal?: boolean;
  receivedTotal?: string;
  dueDate: Date | null;
  businessDate?: string;
  expenseFallbackDate?: string;
  supplierName?: string;
}) {
  const audit = await tx.shoppingRequestCorrection.findFirst({
    where: { id: input.correctionId, storeId: input.storeId, actorId: input.actorId },
    select: { shoppingRequestId: true, afterSnapshot: true },
  });
  if (!audit) throw new Error("Riwayat koreksi tidak tersedia.");

  const state = await loadCorrectionPaymentState(tx, {
    storeId: input.storeId, purchaseId: input.purchaseId, excludeCorrectionId: input.correctionId,
  });
  const purchase = await tx.goodsPurchase.findFirst({
    where: { id: input.purchaseId, storeId: input.storeId, shoppingRequestId: audit.shoppingRequestId, status: "APPROVED" },
    select: { id: true, shoppingRequestId: true, number: true, totalAmount: true, paymentMethod: true, paymentDueDate: true, supplierNameSnapshot: true,
      payments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, method: true, amount: true, dueDate: true, transferPaidAt: true, note: true } },
      expense: { select: { id: true, storeId: true, deletedAt: true, occurredAt: true } }, shoppingRequest: { select: { expense: { select: { id: true, storeId: true, deletedAt: true, occurredAt: true } } } }, supplierPayable: { select: { id: true, storeId: true,
        payments: { where: { origin: "AUTO", automaticKey: { startsWith: "giro-due:" } }, select: { paidAt: true } },
      } } },
  });
  if (!purchase) throw new Error("Pembelian tidak tersedia.");
  let expense = purchase.expense ?? purchase.shoppingRequest?.expense;
  if (expense && (expense.deletedAt || expense.storeId !== input.storeId)) throw new Error("Pengeluaran pembelian tidak tersedia di toko ini.");
  if (purchase.supplierPayable && purchase.supplierPayable.storeId !== input.storeId) throw new Error("Utang pembelian tidak tersedia di toko ini.");

  const recordedPayments = input.recordedPayments ?? [];
  const calculatedPlan = buildCorrectionFinancePlan({
    oldTotal: purchase.totalAmount.toFixed(2), lines: input.lines,
    sources: [...state.sources, ...recordedPaymentSources(recordedPayments)], allocations: input.allocations, corrections: input.corrections,
  });
  const resolvedTotal = input.preservePurchaseTotal ? purchase.totalAmount.toFixed(2) : input.receivedTotal;
  const plan = resolvedTotal !== undefined ? {
    ...calculatedPlan,
    newTotal: resolvedTotal,
    ...summarizeCorrectionPayment(resolvedTotal, calculatedPlan.paid),
  } : calculatedPlan;
  const savedSnapshot = readCorrectionPaymentSnapshot(audit.afterSnapshot);
  const sourceKeys = (sources: CorrectionPaymentSource[]) => sources
    .map((source) => JSON.stringify([source.sourceKind, source.paymentId, source.amount, source.paidAt])).sort();
  const allocationKeys = (allocations: CorrectionPaymentAllocation[]) => allocations
    .map((allocation) => JSON.stringify([allocation.sourceKind, allocation.paymentId, allocation.method, allocation.amount])).sort();
  if (JSON.stringify(sourceKeys(savedSnapshot.sources)) !== JSON.stringify(sourceKeys(plan.paymentSnapshot.sources)) ||
      JSON.stringify(allocationKeys(savedSnapshot.allocations)) !== JSON.stringify(allocationKeys(plan.paymentSnapshot.allocations))) {
    throw new Error("Riwayat pembayaran berubah. Muat ulang dan coba lagi.");
  }
  if (await tx.shoppingRequestCorrectionAllocation.count({ where: { correctionId: input.correctionId } })) {
    throw new Error("Alokasi pembayaran koreksi sudah tersimpan.");
  }
  const sources = new Map(plan.paymentSnapshot.sources.map((source) => [JSON.stringify([source.sourceKind, source.paymentId]), source]));
  if (plan.paymentSnapshot.allocations.length) {
    await tx.shoppingRequestCorrectionAllocation.createMany({ data: plan.paymentSnapshot.allocations.map((allocation) => {
      const source = sources.get(JSON.stringify([allocation.sourceKind, allocation.paymentId]));
      if (!source) throw new Error("Sumber pembayaran tidak tersedia.");
      return { correctionId: input.correctionId, ...allocation, sourceAmount: source.amount, paidAt: new Date(`${source.paidAt}T00:00:00.000Z`), details: {} };
    }) });
  }
  const schedule = resolveCorrectionSchedule({ total: plan.newTotal, schedule: input.schedule,
    previous: purchase.payments.map(({ transferPaidAt, ...row }) => ({
      ...row, amount: row.amount.toFixed(2), dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
      ...(transferPaidAt ? { transferPaidAt: transferPaidAt.toISOString().slice(0, 10) } : {}),
    })),
    method: input.method, dueDate: input.dueDate?.toISOString().slice(0, 10) ?? null });
  for (const payment of input.receivedTotal === undefined ? purchase.supplierPayable?.payments ?? [] : []) {
    const day = payment.paidAt.toISOString().slice(0, 10);
    const previous = purchase.payments.length
      ? purchase.payments.filter(row => row.method === "GIRO" && row.dueDate?.toISOString().slice(0, 10) === day)
        .map(row => row.amount.toFixed(2))
      : purchase.paymentMethod === "GIRO" && purchase.paymentDueDate?.toISOString().slice(0, 10) === day
        ? [purchase.totalAmount.toFixed(2)] : [];
    const updated = schedule.filter(row => row.method === "GIRO" && row.dueDate === day).map(row => row.amount);
    if (previous.sort().join(",") !== updated.sort().join(",")) {
      throw new Error("Jadwal Giro yang sudah lunas otomatis tidak dapat diubah. Periksa riwayat pembayarannya.");
    }
  }
  const method = schedule.length && schedule.every(row => row.method === schedule[0].method) ? schedule[0].method : null;
  const dueDate = schedule.filter(row => row.method === "GIRO").map(row => row.dueDate!).sort()[0];
  const giroDueDate = dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null;
  const paymentDueDate = giroDueDate;
  for (const [index, row] of schedule.entries()) {
    const data = {
      method: row.method, amount: row.amount, note: row.note,
      dueDate: row.dueDate ? new Date(`${row.dueDate}T00:00:00.000Z`) : null,
      transferPaidAt: row.transferPaidAt ? new Date(`${row.transferPaidAt}T00:00:00.000Z`) : null,
    };
    if (purchase.payments[index]) await tx.goodsPurchasePayment.update({ where: { id: purchase.payments[index].id }, data });
    else await tx.goodsPurchasePayment.create({ data: { ...data, goodsPurchaseId: purchase.id, createdById: input.actorId } });
  }
  if (purchase.payments.length > schedule.length) await tx.goodsPurchasePayment.deleteMany({ where: { goodsPurchaseId: purchase.id, id: { in: purchase.payments.slice(schedule.length).map(row => row.id) } } });
  await tx.goodsPurchase.update({ where: { id: purchase.id }, data: {
    totalAmount: plan.newTotal, totalBasis: input.totalBasis ?? "RECEIVED", paymentMethod: method, paymentDueDate,
    ...(input.followSchedule !== undefined ? { followPaymentSchedule: input.followSchedule } : {}),
  } });
  if (!expense && input.totalBasis === "ORDERED" && !recordedPayments.length) return plan;
  if (!expense) {
    const expenseDate = input.businessDate ?? (recordedPayments.length ? input.expenseFallbackDate : undefined);
    // A synthetic receipt establishes cost, never evidence that cash changed hands.
    await tx.goodsPurchase.update({ where: { id: purchase.id }, data: { initialTransferAmount: "0.00", initialTransferPaidAt: null } });
    expense = await tx.expense.create({ data: { storeId: input.storeId, recordedById: input.actorId,
      goodsPurchaseId: purchase.id, shoppingRequestId: purchase.shoppingRequestId, applicantName: input.supplierName ?? purchase.supplierNameSnapshot,
      category: "SUPPLIES", description: `Koreksi pembelian ${purchase.number}`, amount: plan.newTotal, changeAmount: 0,
      occurredAt: expenseDate ? new Date(`${expenseDate}T00:00:00.000Z`) : new Date(), hasMissingCostSnapshot: false },
      select: { id: true, storeId: true, deletedAt: true, occurredAt: true } });
  }
  const currentExpenseDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(expense.occurredAt);
  const shiftedOccurredAt = input.businessDate
    ? new Date(expense.occurredAt.getTime() + Date.parse(`${input.businessDate}T00:00:00.000Z`) - Date.parse(`${currentExpenseDate}T00:00:00.000Z`))
    : undefined;
  if (!input.preservePurchaseTotal || shiftedOccurredAt || input.supplierName !== undefined) {
    const updatedExpense = await tx.expense.updateMany({ where: { id: expense.id, storeId: input.storeId, deletedAt: null }, data: {
      ...(!input.preservePurchaseTotal ? { amount: plan.newTotal } : {}),
      ...(shiftedOccurredAt ? { occurredAt: shiftedOccurredAt } : {}),
      ...(input.supplierName !== undefined ? { applicantName: input.supplierName } : {}),
    } });
    if (updatedExpense.count !== 1) throw new Error("Pengeluaran pembelian berubah. Muat ulang dan coba lagi.");
  }
  let payableId = purchase.supplierPayable?.id;
  if (purchase.supplierPayable) {
    const updatedPayable = await tx.supplierPayable.updateMany({ where: { id: purchase.supplierPayable.id, storeId: input.storeId, goodsPurchaseId: purchase.id }, data: {
      amount: plan.newTotal, dueDate: giroDueDate,
      ...(input.businessDate ? { debtDate: new Date(`${input.businessDate}T00:00:00.000Z`) } : {}),
      ...(input.supplierName !== undefined ? { supplierName: input.supplierName } : {}),
    } });
    if (updatedPayable.count !== 1) throw new Error("Utang pembelian berubah. Muat ulang dan coba lagi.");
  } else if (recordedPayments.length || schedule.some(row => row.method === "GIRO")) {
    const debtDate = input.businessDate ?? currentExpenseDate;
    const payable = await tx.supplierPayable.create({
      data: { id: randomUUID(), storeId: input.storeId, goodsPurchaseId: purchase.id, supplierName: input.supplierName ?? purchase.supplierNameSnapshot, amount: plan.newTotal, debtDate: new Date(`${debtDate}T00:00:00.000Z`), dueDate: giroDueDate, giroHistoryVerifiedAt: new Date(), createdById: input.actorId },
      select: { id: true },
    });
    payableId = payable.id;
  }
  if (recordedPayments.length && payableId) {
    await permitSystemPayablePayment(tx);
    await tx.supplierPayablePayment.createMany({ data: recordedPayments.map(row => ({
      id: row.id, payableId, amount: row.amount, paidAt: new Date(`${row.paidAt}T00:00:00.000Z`),
      recordedMethod: row.method, createdById: input.actorId,
    })) });
  }
  return plan;
}
