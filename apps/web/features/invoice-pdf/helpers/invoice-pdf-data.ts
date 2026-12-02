/**
 * Pure data-transformation layer for invoice PDF generation.
 * Takes a Transaction + store settings and produces a plain
 * serializable object with all fields needed by the PDF template.
 *
 * Zero side-effects. Fully unit-testable.
 */

import type { Transaction } from "@/hooks/useTransactions";
import { formatTaxRate, getTransactionTaxRate } from "@/features/transaction-tax/helpers/tax-calculation";
import { formatDraftNumberForDisplay } from "@/features/transactions-draft/helpers/draft-number";
import { getFinalReceiptDocumentName } from "@/features/transaction-history/helpers/receipt-item-name";
import {
  buildReceiptPaymentLines,
  type ReceiptPaymentLine,
} from "@/lib/receipt-payment-lines";

/* ── Types ──────────────────────────────────────────────────────── */

export interface StoreSettings {
  name: string;
  address: string;
  phone: string;
}

export interface InvoicePdfItem {
  no: number;
  productName: string;
  size: string;
  quantity: number;
  unit: string;
  unitPriceFormatted: string;
  subtotalFormatted: string;
  discountFormatted?: string;
}

export interface InvoicePdfTotals {
  grandTotal: number;
  grandTotalFormatted: string;
  amountPaid: number;
  amountPaidFormatted: string;
  change: number;
  changeFormatted: string;
  remaining: number;
  remainingFormatted: string;
  paymentLabel: string;
  balanceLabel: string;
  isCancelled: boolean;
  cancelLabel: string | null;
  paymentsList: ReceiptPaymentLine[];
}

export interface InvoicePdfData {
  taxRateFormatted: string;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  invoiceNumber: string;
  customerName: string;
  salesName: string;
  paymentMethod: string;
  paymentTermsLabel: string | null;
  date: string;
  status: { label: string; color: string };
  items: InvoicePdfItem[];
  hasSize: boolean;
  emptyRowCount: number;
  totals: InvoicePdfTotals;
  note: string | null;
  isCancelled: boolean;
  isDP: boolean;
  isTempo: boolean;
}

/* ── Status display ─────────────────────────────────────────────── */

const STATUS_DISPLAY_MAP: Record<string, { label: string; color: string }> = {
  DRAFT: { label: "BELUM LUNAS", color: "#b45309" },
  PENDING_APPROVAL: { label: "MENUNGGU PERSETUJUAN", color: "#1d4ed8" },
  DP: { label: "UANG MUKA (DP)", color: "#b45309" },
  VOIDED: { label: "DIBATALKAN", color: "#64748b" },
  REFUNDED: { label: "DIREFUND", color: "#dc2626" },
};

const DEFAULT_STATUS_DISPLAY = { label: "LUNAS", color: "#047857" };

export function getStatusDisplay(
  status: string
): { label: string; color: string } {
  return STATUS_DISPLAY_MAP[status] ?? DEFAULT_STATUS_DISPLAY;
}

/* ── Totals computation ─────────────────────────────────────────── */

export function computeTotals(transaction: Transaction): InvoicePdfTotals {
  const grandTotal = Number(transaction.total);
  const amountPaid = Number(transaction.amountPaid);
  const change = Number(transaction.change);
  const isDP = transaction.status === "DP";
  const isTempo = transaction.paymentMethod === "TEMPO";
  const isVoided = transaction.status === "VOIDED";
  const isRefunded = transaction.status === "REFUNDED";
  const isCancelled = isVoided || isRefunded;
  const hasActiveBalance =
    (transaction.status === "COMPLETED" || isDP) && (isDP || isTempo);
  const remaining = hasActiveBalance
    ? Math.max(0, grandTotal - amountPaid)
    : 0;
  const paymentsList = buildReceiptPaymentLines(transaction);

  return {
    grandTotal,
    grandTotalFormatted: grandTotal.toLocaleString("id-ID"),
    amountPaid,
    amountPaidFormatted: amountPaid.toLocaleString("id-ID"),
    change,
    changeFormatted: change.toLocaleString("id-ID"),
    remaining,
    remainingFormatted: remaining.toLocaleString("id-ID"),
    paymentLabel: isTempo ? "TEMPO/TAGIHAN" : isDP ? "UANG MUKA" : "TUNAI",
    balanceLabel: isTempo ? "SISA TAGIHAN" : isDP ? "SISA" : "KEMBALI",
    isCancelled,
    cancelLabel: isVoided
      ? "DIBATALKAN"
      : isRefunded
        ? "DIREFUND"
        : null,
    paymentsList,
  };
}

/* ── Receipt size formatting ────────────────────────────────────── */

export function formatReceiptSize(
  size?: string | null
): string {
  return size?.split(" = ")[0] ?? "";
}

/* ── Indonesian date formatting ─────────────────────────────────── */

export function formatIndonesianDate(dateStr: string): string {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/* ── Number formatting ──────────────────────────────────────────── */

function formatNumber(n: number): string {
  return Number(n).toLocaleString("id-ID");
}

/* ── Main builder ───────────────────────────────────────────────── */

export function buildInvoicePdfData(
  transaction: Transaction,
  storeSettings: StoreSettings
): InvoicePdfData {
  const items = transaction.items || [];
  const serviceItems = items.filter((item) => item.printingServiceId);
  const hasSize = serviceItems.length > 0;

  const rawInvoice =
    transaction.invoiceNumber ??
    formatDraftNumberForDisplay(transaction.draftNumber) ??
    "";
  const invoiceNumber = rawInvoice.replace(/-/g, "/");

  const MIN_ROWS = 5;
  const emptyRowCount = Math.max(0, MIN_ROWS - items.length);

  const totals = computeTotals(transaction);
  const isTempo = transaction.paymentMethod === "TEMPO";
  const status =
    isTempo && totals.remaining > 0
      ? { label: "BELUM LUNAS", color: "#b45309" }
      : getStatusDisplay(transaction.status);

  const pdfItems: InvoicePdfItem[] = items.map((item, index) => {
    const unit = item.quotationUnit ?? (item.product?.unit || item.printingService?.unit || item.rawMaterialUnit || "pcs");
    return {
      no: index + 1,
      productName: getFinalReceiptDocumentName(item) || item.productName,
      size: formatReceiptSize(item.size) || "-",
      quantity: item.quantity,
      unit,
      unitPriceFormatted: formatNumber(item.unitPrice),
      subtotalFormatted: formatNumber(item.subtotal),
      discountFormatted: Number(item.discount) > 0 ? formatNumber(Number(item.discount ?? 0)) : undefined,
    };
  });

  return {
    storeName: storeSettings.name,
    taxRateFormatted: formatTaxRate(getTransactionTaxRate(transaction)),
    storeAddress: storeSettings.address,
    storePhone: storeSettings.phone,
    invoiceNumber,
    customerName: transaction.customerName || "Pelanggan Umum",
    salesName:
      transaction.salesName ??
      transaction.salesperson?.name ??
      "-",
    paymentMethod: totals.paymentsList.length > 0
      ? totals.paymentsList.map(p => p.label === "TUNAI" ? "Tunai" : p.label).join(", ")
      : isTempo
        ? "Tempo/Tagihan"
        : transaction.paymentMethod === "CASH" ? "Tunai" : transaction.paymentMethod,
    paymentTermsLabel: isTempo ? "TEMPO/TAGIHAN" : null,
    date: formatIndonesianDate(
      transaction.invoiceDate || transaction.createdAt || new Date().toISOString()
    ),
    status,
    items: pdfItems,
    hasSize,
    emptyRowCount,
    totals,
    note: transaction.note 
      ? transaction.note.replace(/(?: \| )?Pelunasan(?: piutang)? [\d.,]+ \([A-Z]+\)(?:, [\d.,]+ \([A-Z]+\))*/g, "").trim() || null
      : null,
    isCancelled: totals.isCancelled,
    isDP: transaction.status === "DP",
    isTempo,
  };
}
