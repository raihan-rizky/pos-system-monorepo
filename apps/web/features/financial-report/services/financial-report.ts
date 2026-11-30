import { db } from "@pos/db";
import { buildReportSummaryCatalog } from "../helpers/report-breakdowns";
import { loadReportExpenses } from "./report-expenses";
import { loadIncomePeriod } from "./daily-income";
import { buildFinancialReport } from "../helpers/report-core";
import { buildReportPeriodBalances, type ReportPeriodBalance } from "../helpers/report-period-balances";
import { financialReportReceiptType, type ReportEvidenceSink } from "../helpers/report-evidence";

function addOneJakartaDay(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function toDateBounds(dateFrom: string, dateTo: string) {
  return {
    gte: new Date(`${dateFrom}T00:00:00+07:00`),
    lt: addOneJakartaDay(dateTo),
  };
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  if (value && typeof value === "object" && "toString" in value) {
    return Number(value.toString()) || 0;
  }
  return 0;
}

export async function loadFinancialReport(storeId: string, dateFrom: string, dateTo: string, {
  canReadReceivableBalance = false, includeSummaryCatalog = false, includeExpenses = true, profitScope = "all", onEvidence, balanceCheckpoints,
}: {
  canReadReceivableBalance?: boolean;
  includeSummaryCatalog?: boolean;
  includeExpenses?: boolean;
  profitScope?: "all" | "ATK";
  onEvidence?: ReportEvidenceSink;
  balanceCheckpoints?: { dates: string[]; onPoint: (date: string, balance: ReportPeriodBalance | undefined) => void };
} = {}) {
  const dateBounds = toDateBounds(dateFrom, dateTo);
  const manualBalancePromise = canReadReceivableBalance
    ? db.customerReceivable.findMany({
        where: { storeId, debtDate: { lte: new Date(`${dateTo}T00:00:00Z`) } },
        select: {
          id: true, debtDate: true, amount: true, amountPaid: true,
          payments: { select: { method: true, amount: true, paidAt: true, createdAt: true } },
        },
      })
    : Promise.resolve(undefined);

  const [
    transactions,
    shifts,
    inventoryLogs,
    expenseSummary,
    income,
    balanceManualReceivables,
    balanceTransactions,
  ] = await Promise.all([
    db.transaction.findMany({
      where: {
        storeId,
        status: { in: ["COMPLETED", "DP"] },
        invoiceDate: dateBounds,
      },
      orderBy: { invoiceDate: "desc" },
      select: {
        id: true,
        invoiceNumber: true,
        customerId: true,
        salespersonId: true,
        transactionCategory: true,
        printingSubcategory: true,
        printingReceipt: { select: { subcategory: true } },
        invoiceDate: true,
        createdAt: true,
        status: true,
        paymentMethod: true,
        total: true,
        tax: true,
        amountPaid: true,
        change: true,
        discount: true,
        salesName: true,
        salesperson: { select: { name: true } },
        payments: {
          select: { method: true, amount: true, createdAt: true },
        },
        debtPaymentLogs: { select: { id: true } },
        items: {
          select: {
            productId: true,
            printingServiceId: true,
            productName: true,
            quantity: true,
            subtotal: true,
            unitCost: true,
            product: {
              select: {
                category: { select: { name: true } },
                catalogSubcategory: { select: { group: true, name: true } },
              },
            },
          },
        },
      },
    }),
    db.cashierShift.findMany({
      where: {
        storeId,
        openedAt: dateBounds,
      },
      orderBy: { openedAt: "desc" },
      select: {
        id: true,
        openedAt: true,
        closedAt: true,
        openingBalance: true,
        expectedBalance: true,
        closingBalance: true,
        discrepancy: true,
        status: true,
        cashier: { select: { name: true } },
      },
    }),
    db.inventoryLog.findMany({
      where: {
        product: { storeId },
        createdAt: dateBounds,
        OR: [
          { reason: { in: ["WASTE", "USAGE", "OPNAME", "MANUAL_ADJUSTMENT"] } },
          { reason: null },
        ],
      },
      select: {
        id: true,
        type: true,
        reason: true,
        quantity: true,
        unitCost: true,
        createdAt: true,
      },
    }),
    includeExpenses ? loadReportExpenses(storeId, dateFrom, dateTo, { onEvidence }) : undefined,
    loadIncomePeriod(storeId, dateFrom, dateTo, { includeReportMetadata: true }),
    manualBalancePromise,
    db.transaction.findMany({
      where: {
        storeId,
        status: { in: ["COMPLETED", "DP"] },
        invoiceDate: { lt: dateBounds.lt },
        OR: [
          { status: "DP", paymentMethod: { not: "TEMPO" } },
          { paymentMethod: { not: "TEMPO" }, debtPaymentLogs: { some: {} } },
          ...(canReadReceivableBalance ? [{ paymentMethod: "TEMPO" as const }] : []),
        ],
      },
      select: {
        id: true, invoiceNumber: true, invoiceDate: true, createdAt: true, status: true, paymentMethod: true,
        transactionCategory: true, printingSubcategory: true,
        printingReceipt: { select: { subcategory: true } },
        total: true, amountPaid: true, change: true, offlineSyncMetadata: true,
        payments: { select: { method: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        debtPaymentLogs: { where: { storeId }, select: { paymentMethod: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    }),
  ]);

  if (canReadReceivableBalance && (onEvidence || balanceCheckpoints)) {
    const jakartaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
    });
    if (onEvidence) {
      for (const invoice of balanceTransactions) {
        if (invoice.paymentMethod !== "TEMPO") continue;
        const balance = buildReportPeriodBalances(dateFrom, dateTo, [invoice], []).receivables;
        if (balance?.closing) onEvidence("receivable", {
          id: invoice.id, invoiceId: invoice.id, label: invoice.invoiceNumber || "Nota tempo",
          date: jakartaDate.format(invoice.invoiceDate), amount: balance.closing,
          receiptType: financialReportReceiptType(invoice),
        });
      }
      for (const receivable of balanceManualReceivables ?? []) {
        const balance = buildReportPeriodBalances(dateFrom, dateTo, [], [receivable]).receivables;
        if (balance?.closing) onEvidence("receivable", {
          id: receivable.id, label: "Piutang manual",
          date: receivable.debtDate.toISOString().slice(0, 10), amount: balance.closing,
        });
      }
    }
    for (const date of balanceCheckpoints?.dates ?? []) {
      balanceCheckpoints?.onPoint(date, buildReportPeriodBalances(dateFrom, date, balanceTransactions, balanceManualReceivables).receivables);
    }
  }

  const summaryCatalog = includeSummaryCatalog
    ? buildReportSummaryCatalog(await db.productSubcategory.findMany({
        select: { group: true, name: true, legacyCategory: { select: { name: true } } },
      }))
    : undefined;

  return {
    ...buildFinancialReport({
      dateFrom,
      dateTo,
      collectionTransactions: [],
      receiptContributions: income.contributions,
      balanceTransactions,
      balanceManualReceivables,
      onEvidence,
      profitScope,
      transactions: transactions.map((transaction) => ({
        ...transaction,
        createdAt: transaction.invoiceDate,
        total: toNumber(transaction.total),
        tax: toNumber(transaction.tax),
        amountPaid: toNumber(transaction.amountPaid),
        change: toNumber(transaction.change),
        discount: toNumber(transaction.discount),
        payments: transaction.payments.map((payment) => ({
          ...payment,
          amount: toNumber(payment.amount),
        })),
        items: transaction.items.map((item) => ({
          ...item,
          quantity: toNumber(item.quantity),
          subtotal: toNumber(item.subtotal),
          unitCost:
            item.unitCost === null || item.unitCost === undefined
              ? null
              : toNumber(item.unitCost),
        })),
      })),
      shifts: shifts.map((shift) => ({
        ...shift,
        openingBalance: toNumber(shift.openingBalance),
        expectedBalance: toNumber(shift.expectedBalance),
        closingBalance: toNumber(shift.closingBalance),
        discrepancy: toNumber(shift.discrepancy),
      })),
      inventoryLogs: inventoryLogs.map((logRow) => ({
        id: logRow.id,
        type: logRow.type,
        reason: logRow.reason,
        quantity: toNumber(logRow.quantity),
        unitCost:
          logRow.unitCost === null || logRow.unitCost === undefined
            ? null
            : toNumber(logRow.unitCost),
        createdAt: logRow.createdAt,
      })),
      expenseSummary,
    }),
    ...(summaryCatalog ? { summaryCatalog } : {}),
  };
}
