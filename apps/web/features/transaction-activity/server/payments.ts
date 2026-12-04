import type { Prisma } from "@pos/db";
import { formatRupiahPrecise } from "@/lib/utils";
import { recordTransactionActivity } from "./record";

type InvoiceActivity = Pick<Parameters<typeof recordTransactionActivity>[1], "storeId" | "transactionId" | "invoiceNumber" | "actor">;

const statusLabels: Record<string, string> = {
  DRAFT: "Faktur sementara",
  PENDING_APPROVAL: "Menunggu persetujuan",
  COMPLETED: "Selesai",
  DP: "DP",
  VOIDED: "Void",
  REFUNDED: "Refund",
};

const methodLabels: Record<string, string> = {
  CASH: "Tunai",
  CREDIT: "Kartu kredit",
  DEBIT: "Kartu debit",
  TRANSFER: "Transfer",
};

export function transactionStatusLabel(status: string) {
  return statusLabels[status] ?? status;
}

export function paymentMethodLabel(method: string) {
  return methodLabels[method] ?? method;
}

function paymentSummary(amount: number, methods: string[]) {
  return [formatRupiahPrecise(amount), ...new Set(methods.map(paymentMethodLabel))].join(" · ");
}

export async function recordInitialPaymentActivity(
  tx: Prisma.TransactionClient,
  input: InvoiceActivity & { status: string; paymentMethod: string; amount: number; methods: string[] },
) {
  const { status, paymentMethod, amount, methods, ...invoice } = input;
  if (amount <= 0 || status === "PENDING_APPROVAL" || status === "DRAFT") return;

  await recordTransactionActivity(tx, {
    ...invoice,
    source: "payment",
    kind: "payment.initial",
    label: status === "DP" || paymentMethod === "TEMPO" ? "Uang muka diterima" : "Pembayaran awal diterima",
    summary: paymentSummary(amount, methods.length ? methods : [paymentMethod]),
    eventKey: "payment.initial:" + invoice.transactionId,
  });
}

export async function recordProductionStartActivity(tx: Prisma.TransactionClient, invoice: InvoiceActivity) {
  await recordTransactionActivity(tx, {
    ...invoice,
    source: "production",
    kind: "production.started",
    label: "Pesanan masuk produksi",
    nextValue: "Sedang diproduksi",
    eventKey: "production.started:" + invoice.transactionId,
  });
}

export async function recordReceivablePaymentActivity(
  tx: Prisma.TransactionClient,
  input: InvoiceActivity & { amount: number; methods: string[]; previousBalance: number; remainingBalance: number },
) {
  const { amount, methods, previousBalance, remainingBalance, ...invoice } = input;
  const settled = Math.round(remainingBalance * 100) <= 0;
  await recordTransactionActivity(tx, {
    ...invoice,
    source: "payment",
    kind: settled ? "payment.settled" : "payment.installment",
    label: settled ? "Piutang nota dilunasi" : "Cicilan piutang nota diterima",
    summary: paymentSummary(amount, methods),
    previousValue: formatRupiahPrecise(previousBalance),
    nextValue: formatRupiahPrecise(Math.max(0, remainingBalance)),
  });
}
