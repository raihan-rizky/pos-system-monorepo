export type ReportEvidenceKind = "invoice" | "manualIncome" | "stockLoss" | "expense" | "receivable";

export type ReportEvidenceRow = {
  id: string;
  label: string;
  date: string;
  amount: number | null;
  lines?: Array<{ label: string; revenue: number; cost: number | null }>;
  profitLines?: ReportEvidenceRow["lines"];
  salesAllocations?: Array<{ category: string; amount: number }>;
  invoiceId?: string;
  missingDetails?: true;
};

export type ReportEvidenceSink = (kind: ReportEvidenceKind, row: ReportEvidenceRow) => void;
