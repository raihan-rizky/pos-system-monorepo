export type ReportEvidenceKind = "invoice" | "manualIncome" | "stockLoss" | "expense" | "receivable";
export type ReportReceiptType = "ATK" | "SPANDUK" | "PERCETAKAN" | "PLAT" | "STEMPEL" | "PRINT" | "UNKNOWN";
export type ReportReceiptSource = {
  transactionCategory?: string | null;
  printingSubcategory?: string | null;
  printingReceipt?: { subcategory?: string | null } | null;
};

export function financialReportReceiptType(transaction: ReportReceiptSource): ReportReceiptType {
  const types = [transaction.printingReceipt?.subcategory, transaction.printingSubcategory, transaction.transactionCategory]
    .flatMap(value => value?.trim() ? [value.trim().toLocaleUpperCase()] : []);
  if (types.includes("ATK")) return "ATK";
  if (types.some(value => value.includes("SPANDUK"))) return "SPANDUK";
  if (types.some(value => value.includes("PLAT"))) return "PLAT";
  if (types.some(value => value.includes("STEMPEL"))) return "STEMPEL";
  if (types.some(value => value.includes("PRINT"))) return "PRINT";
  if (types.some(value => value.includes("PERCETAKAN") || value.includes("CETAK"))) return "PERCETAKAN";
  return "UNKNOWN";
}

export type ReportEvidenceRow = {
  id: string;
  label: string;
  date: string;
  amount: number | null;
  lines?: Array<{ label: string; revenue: number; cost: number | null }>;
  profitLines?: ReportEvidenceRow["lines"];
  salesAllocations?: Array<{ category: string; amount: number }>;
  customerId?: string;
  salespersonId?: string;
  salespersonName?: string;
  receiptType?: ReportReceiptType;
  invoiceId?: string;
  missingDetails?: true;
};

export type ReportEvidenceSink = (kind: ReportEvidenceKind, row: ReportEvidenceRow) => void;
