import { netInitialPayments } from "@/features/customer-debt/helpers/net-initial-payments";

type Payment = { amount: unknown; method: string; createdAt: Date };

export type ReportBalanceTransaction = {
  invoiceDate?: Date;
  createdAt: Date;
  status: string;
  paymentMethod: string;
  total: unknown;
  amountPaid: unknown;
  change?: unknown;
  offlineSyncMetadata?: unknown;
  payments?: Payment[];
  debtPaymentLogs?: Array<{ amount?: unknown; paymentMethod?: string; createdAt?: Date }>;
};

export type ReportBalanceManualReceivable = {
  debtDate: Date;
  amount: unknown;
  amountPaid: unknown;
  payments: Array<Payment & { paidAt: Date | null }>;
};

const wib = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
});

function cents(value: unknown) {
  return Math.max(0, Math.round(Number(value ?? 0) * 100) || 0);
}

function emptyBalance() {
  return { opening: 0, originated: 0, paid: 0, closing: 0, incompleteCount: 0 };
}

export type ReportPeriodBalance = ReturnType<typeof emptyBalance>;

function addBalance(
  balance: ReportPeriodBalance,
  dateFrom: string,
  dateTo: string,
  issued: string,
  principal: number,
  expectedPaid: number,
  payments: Array<{ date: string; amount: number }>,
  missingDates = false,
) {
  if (issued > dateTo || principal === 0) return;
  const paidBy = (predicate: (date: string) => boolean) =>
    Math.min(principal, payments.reduce((sum, row) => sum + (predicate(row.date) ? row.amount : 0), 0));
  const beforePeriod = principal - paidBy(date => date < dateFrom);
  const opening = issued < dateFrom ? beforePeriod : 0;
  const originated = issued >= dateFrom ? beforePeriod : 0;
  const closing = principal - paidBy(date => date <= dateTo);
  balance.opening += opening;
  balance.originated += originated;
  balance.paid += opening + originated - closing;
  balance.closing += closing;
  if (missingDates || paidBy(() => true) !== expectedPaid) balance.incompleteCount++;
}

function asRupiah(balance: ReportPeriodBalance): ReportPeriodBalance {
  return {
    opening: balance.opening / 100,
    originated: balance.originated / 100,
    paid: balance.paid / 100,
    closing: balance.closing / 100,
    incompleteCount: balance.incompleteCount,
  };
}

export function projectReportTransactionBalance(transaction: ReportBalanceTransaction) {
  const logs = transaction.debtPaymentLogs ?? [];
  const principal = cents(transaction.total);
  const retained = Math.min(principal, Math.max(0, cents(transaction.amountPaid) - cents(transaction.change)));
  const settlements = logs.flatMap(log => log.createdAt && log.paymentMethod && log.paymentMethod !== "TEMPO"
    ? [{ method: log.paymentMethod, amount: cents(log.amount) / 100, createdAt: log.createdAt }]
    : []);
  const settlementTotal = settlements.reduce((sum, row) => sum + cents(row.amount), 0);
  const settlementLimit = Math.min(retained, settlementTotal);
  const initialLimit = (retained - settlementLimit) / 100;
  const initial = (transaction.payments ?? []).map(payment => transaction.offlineSyncMetadata
    ? { ...payment, createdAt: transaction.createdAt }
    : payment);
  const inferredInitial = initial.length === 0 && transaction.paymentMethod !== "TEMPO" && initialLimit > 0;
  const initialLedger = inferredInitial
    ? [{ method: transaction.paymentMethod, amount: initialLimit, createdAt: transaction.createdAt }]
    : initial;
  const events = [
    ...netInitialPayments(initialLedger, { total: initialLimit, amountPaid: initialLimit }),
    ...netInitialPayments(settlements, { total: settlementLimit / 100, amountPaid: settlementLimit / 100 }),
  ];
  return {
    issuedAt: transaction.invoiceDate ?? transaction.createdAt,
    principal, retained,
    events: events.map(row => ({ date: wib.format(row.createdAt), amount: cents(row.amount) })),
    incomplete: inferredInitial || logs.some(row => !row.createdAt || row.amount == null || !row.paymentMethod)
      || events.reduce((sum, row) => sum + cents(row.amount), 0) !== retained,
  };
}

export function buildReportPeriodBalances(
  dateFrom: string,
  dateTo: string,
  transactions: ReportBalanceTransaction[],
  manualReceivables?: ReportBalanceManualReceivable[],
) {
  const outstandingDp = emptyBalance();
  const tempo = emptyBalance();
  const manual = emptyBalance();

  for (const transaction of transactions) {
    if (transaction.status !== "COMPLETED" && transaction.status !== "DP") continue;
    const isTempo = transaction.paymentMethod === "TEMPO";
    const logs = transaction.debtPaymentLogs ?? [];
    if (isTempo ? !manualReceivables : transaction.status !== "DP" && logs.length === 0) continue;
    const ledger = projectReportTransactionBalance(transaction);
    addBalance(isTempo ? tempo : outstandingDp, dateFrom, dateTo, wib.format(ledger.issuedAt),
      ledger.principal, ledger.retained, ledger.events, ledger.incomplete);
  }

  for (const receivable of manualReceivables ?? []) {
    const principal = cents(receivable.amount);
    addBalance(manual, dateFrom, dateTo, receivable.debtDate.toISOString().slice(0, 10),
      principal, Math.min(principal, cents(receivable.amountPaid)),
      receivable.payments.filter(row => row.method !== "TEMPO").map(row => ({
        date: row.paidAt ? row.paidAt.toISOString().slice(0, 10) : wib.format(row.createdAt),
        amount: cents(row.amount),
      })));
  }

  return {
    outstandingDp: asRupiah(outstandingDp),
    ...(manualReceivables ? { receivables: asRupiah({
      opening: tempo.opening + manual.opening,
      originated: tempo.originated + manual.originated,
      paid: tempo.paid + manual.paid,
      closing: tempo.closing + manual.closing,
      incompleteCount: tempo.incompleteCount + manual.incompleteCount,
    }) } : {}),
  };
}
