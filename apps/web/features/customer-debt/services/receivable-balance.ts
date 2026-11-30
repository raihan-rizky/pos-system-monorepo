import { db } from "@pos/db";
import { buildReportPeriodBalances } from "@/features/financial-report/helpers/report-period-balances";

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getAsOfBounds(asOfDate: string) {
  const jakartaStart = new Date(`${asOfDate}T00:00:00+07:00`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate) ||
    !Number.isFinite(jakartaStart.getTime()) ||
    jakartaDateFormatter.format(jakartaStart) !== asOfDate
  ) {
    throw new RangeError("Pilih tanggal yang valid.");
  }

  return {
    invoiceDateEndExclusive: new Date(jakartaStart.getTime() + 86_400_000),
    debtDateInclusive: new Date(`${asOfDate}T00:00:00.000Z`),
  };
}

export async function loadReceivableBreakdown(storeId: string, asOfDate: string): Promise<{ nota: number; manual: number; total: number; incompleteCount: number }> {
  const { invoiceDateEndExclusive, debtDateInclusive } = getAsOfBounds(asOfDate);
  const [transactions, manualReceivables] = await Promise.all([
    db.transaction.findMany({
      where: {
        storeId,
        status: { in: ["COMPLETED", "DP"] },
        paymentMethod: "TEMPO",
        invoiceDate: { lt: invoiceDateEndExclusive },
      },
      select: {
        status: true, paymentMethod: true, invoiceDate: true, createdAt: true, total: true,
        amountPaid: true, change: true, offlineSyncMetadata: true,
        payments: { select: { method: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        debtPaymentLogs: { where: { storeId }, select: { paymentMethod: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    }),
    db.customerReceivable.findMany({
      where: { storeId, debtDate: { lte: debtDateInclusive } },
      select: { debtDate: true, amount: true, amountPaid: true,
        payments: { select: { method: true, amount: true, createdAt: true, paidAt: true } },
      },
    }),
  ]);

  const nota = buildReportPeriodBalances(asOfDate, asOfDate, transactions, []).receivables!;
  const manual = buildReportPeriodBalances(asOfDate, asOfDate, [], manualReceivables).receivables!;
  return {
    nota: nota.closing,
    manual: manual.closing,
    total: (Math.round(nota.closing * 100) + Math.round(manual.closing * 100)) / 100,
    incompleteCount: nota.incompleteCount + manual.incompleteCount,
  };
}

export async function loadReceivableBalance(storeId: string, asOfDate: string): Promise<number> {
  return (await loadReceivableBreakdown(storeId, asOfDate)).total;
}
