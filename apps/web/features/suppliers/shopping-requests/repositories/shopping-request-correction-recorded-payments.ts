import { createHash } from "node:crypto";
import { Prisma } from "@pos/db";
import {
  planCorrectionPayments,
  type CorrectionPaymentAllocation,
  type CorrectionPaymentSource,
} from "../helpers/shopping-request-correction";
import type { CorrectionPaymentSchedule, ShoppingRequestCorrectionInput } from "../types/shopping-request-correction";
import { ShoppingRequestCorrectionError } from "../services/shopping-request-correction-error";

export type NewRecordedPayment = { id: string; method: "TRANSFER" | "GIRO"; amount: string; paidAt: string };
type Payment = ShoppingRequestCorrectionInput["payment"];
type PaymentState = Pick<ReturnType<typeof planCorrectionPayments>, "sources" | "allocations">;

const sourceKey = ({ sourceKind, paymentId }: Pick<CorrectionPaymentSource, "sourceKind" | "paymentId">) =>
  JSON.stringify([sourceKind, paymentId]);

export function recordedPaymentSources(rows: NewRecordedPayment[]): CorrectionPaymentSource[] {
  return rows.map(({ id, amount, paidAt }) => ({ paymentId: id, sourceKind: "PAYABLE_PAYMENT", amount, paidAt }));
}

export function prepareCorrectionRecordedPayments(input: {
  purchaseId: string;
  paymentKey: string;
  total: string;
  current: PaymentState;
  payment: Payment;
  schedule: CorrectionPaymentSchedule[];
  supplierCredit?: string;
}) {
  const recordedPayments: NewRecordedPayment[] = [];
  const recordPayment = (key: string, payment: Omit<NewRecordedPayment, "id">) => {
    const id = createHash("sha256").update(JSON.stringify([input.purchaseId, input.paymentKey, key])).digest("hex");
    const row = { ...payment, id: "purchase-payment:" + id };
    recordedPayments.push(row);
    return { paymentId: row.id, sourceKind: "PAYABLE_PAYMENT" as const, amount: row.amount, method: row.method };
  };
  const { payment, current } = input;
  const credit = new Prisma.Decimal(input.supplierCredit ?? 0);
  if (!payment.followSchedule) {
    const allocations = [...payment.allocations, ...(payment.additions ?? []).map(({ clientId, ...row }) =>
      recordPayment(clientId, row))];
    const paymentPlan = planCorrectionPayments([...current.sources, ...recordedPaymentSources(recordedPayments)], allocations, payment.corrections);
    if (recordedPayments.length && new Prisma.Decimal(paymentPlan.paid).plus(credit).greaterThan(input.total)) {
      throw new ShoppingRequestCorrectionError("Nominal pembayaran baru melebihi sisa utang pembelian.", 422);
    }
    return { schedule: input.schedule, recordedPayments, corrections: payment.corrections, paymentPlan };
  }
  if (payment.corrections.length || payment.additions?.length) {
    throw new ShoppingRequestCorrectionError("Ubah jadwal pembayaran atau lepas centang Ikuti jadwal pembayaran untuk mengoreksi catatan.", 422);
  }

  const methods = new Map<string, Set<NewRecordedPayment["method"]>>();
  for (const allocation of current.allocations) {
    if (!Number(allocation.amount)) continue;
    const key = sourceKey(allocation);
    const entries = methods.get(key) ?? new Set();
    entries.add(allocation.method);
    methods.set(key, entries);
  }
  const available = current.sources.filter(source => Number(source.amount) > 0);
  const transferDates = new Set(available.filter(source => methods.get(sourceKey(source))?.has("TRANSFER"))
    .map(source => source.paidAt));
  const onlyTransfer = input.schedule.filter(row => row.method === "TRANSFER" && Number(row.amount) > 0).length === 1;
  const schedule = input.schedule.map(row => {
    if (row.method !== "TRANSFER" || !Number(row.amount) || row.transferPaidAt) return row;
    if (row.transferPaidAt === undefined && onlyTransfer && transferDates.size === 1) return { ...row, transferPaidAt: [...transferDates][0] };
    throw new ShoppingRequestCorrectionError("Tanggal bayar Transfer wajib diisi untuk setiap tahap Transfer.", 422);
  });
  const stages = schedule.filter(row => Number(row.amount) > 0).map(row => ({
    method: row.method, amount: row.amount, paidAt: (row.method === "TRANSFER" ? row.transferPaidAt : row.dueDate)!,
  }));
  if (!stages.length && (available.length || schedule.length) && new Prisma.Decimal(input.total).greaterThan(0)) {
    throw new ShoppingRequestCorrectionError("Isi jadwal pembayaran untuk mengikuti jadwal.", 422);
  }
  if (stages.length && credit.greaterThan(0)) {
    throw new ShoppingRequestCorrectionError("Pembelian memakai kredit pemasok. Lepas centang Ikuti jadwal pembayaran untuk mengoreksi catatan.", 422);
  }

  const remaining = new Map(available.map(source => [sourceKey(source), source]));
  const matches = new Map<number, CorrectionPaymentSource>();
  const matchStages = (matchesStage: (source: CorrectionPaymentSource, stage: typeof stages[number]) => boolean) => {
    for (const [index, stage] of stages.entries()) {
      if (matches.has(index)) continue;
      const source = [...remaining.values()].find(candidate =>
        methods.get(sourceKey(candidate))?.has(stage.method) && matchesStage(candidate, stage));
      if (!source) continue;
      matches.set(index, source);
      remaining.delete(sourceKey(source));
    }
  };
  matchStages((source, stage) => source.paidAt === stage.paidAt && new Prisma.Decimal(source.amount).equals(stage.amount));
  matchStages((source, stage) => source.paidAt === stage.paidAt);
  matchStages(() => true);

  const corrections: CorrectionPaymentSource[] = [...remaining.values()].map(source => ({ ...source, amount: "0.00" }));
  const allocations: CorrectionPaymentAllocation[] = stages.map((stage, index) => {
    const source = matches.get(index);
    if (!source) return recordPayment("schedule:" + index, stage);
    if (!new Prisma.Decimal(source.amount).equals(stage.amount) || source.paidAt !== stage.paidAt) {
      corrections.push({ ...source, amount: stage.amount, paidAt: stage.paidAt });
    }
    return { paymentId: source.paymentId, sourceKind: source.sourceKind, amount: stage.amount, method: stage.method };
  });
  const paymentPlan = planCorrectionPayments([...current.sources, ...recordedPaymentSources(recordedPayments)], allocations, corrections);
  return { schedule, recordedPayments, corrections, paymentPlan };
}
