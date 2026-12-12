export const TRANSACTION_ACTIVITY_SOURCES = [
  "transaction", "payment", "document", "dispatch", "stock", "production", "receipt_change",
] as const;

export type TransactionActivitySource = (typeof TRANSACTION_ACTIVITY_SOURCES)[number];

export type TransactionActivityEvent = {
  id: string;
  transactionId: string;
  invoiceNumber: string | null;
  occurredAt: string;
  expiresAt?: string;
  source: TransactionActivitySource;
  kind: string;
  actorName: string;
  label: string;
  summary: string | null;
  previousValue: string | null;
  nextValue: string | null;
  receiptChangeId?: string | null;
  receiptChangeSections?: string[];
  receiptTotalBefore?: number | null;
  receiptTotalAfter?: number | null;
};

export type TransactionActivityPage = {
  data: TransactionActivityEvent[];
  nextCursor: string | null;
  days?: { date: string; count: number }[];
  kinds?: { source: TransactionActivitySource; kind: string; label: string }[];
};
