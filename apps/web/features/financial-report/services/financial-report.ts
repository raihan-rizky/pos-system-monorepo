import { db } from "@pos/db";
import { buildReportSummaryCatalog } from "../helpers/report-breakdowns";
import { recognizedExpenseFilter } from "@/features/keuangan/helpers/recognized-expense-filter";
import { findInitialCollections } from "./initial-collections";
import { expenseCategoryLabel } from "@/features/keuangan/helpers/category-meta";
import { withManualPayableSnapshot } from "./manual-payable-period";
import { loadManualReceivablePeriod } from "./manual-receivable-period";
import { buildFinancialReport } from "../helpers/report-core";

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
  canReadReceivableBalance = false, includeSummaryCatalog = false, includeExpenses = true,
}: { canReadReceivableBalance?: boolean; includeSummaryCatalog?: boolean; includeExpenses?: boolean } = {}) {
  const dateBounds = toDateBounds(dateFrom, dateTo);
  const manualBalancePromise = canReadReceivableBalance
    ? db.customerReceivable.findMany({
        where: { storeId, debtDate: { lte: new Date(`${dateTo}T00:00:00Z`) } },
        select: {
          debtDate: true, amount: true, amountPaid: true,
          payments: { select: { method: true, amount: true, paidAt: true, createdAt: true } },
        },
      })
    : Promise.resolve(undefined);

  const [
    transactions,
    shifts,
    inventoryLogs,
    expenseSnapshot,
    debtPayments,
    collectionTransactions,
    balanceManualReceivables,
    manualIncome,
    manualReceivables,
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
        type: true,
        reason: true,
        quantity: true,
        unitCost: true,
        createdAt: true,
      },
    }),
    includeExpenses ? withManualPayableSnapshot(db, storeId, dateFrom, dateTo, tx => tx.expense.findMany({
      where: {
        storeId,
        deletedAt: null,
        occurredAt: dateBounds,
        ...recognizedExpenseFilter(),
      },
      select: {
        amount: true, changeAmount: true, category: true, reportCategory: true,
        customCategory: { select: { name: true } }, hasMissingCostSnapshot: true,
      },
    })) : undefined,
    db.debtPaymentLog.findMany({
      where: {
        storeId,
        createdAt: dateBounds,
        transaction: { status: { in: ["COMPLETED", "DP"] } },
      },
      select: {
        transactionId: true,
        paymentMethod: true,
        amount: true,
        createdAt: true,
        transaction: {
          select: {
            invoiceDate: true,
            salesName: true,
            salesperson: { select: { name: true } },
          },
        },
      },
    }),
    findInitialCollections(db, storeId, dateBounds),
    manualBalancePromise,
    db.manualIncome.findMany({
      where: { storeId, deletedAt: null, occurredAt: dateBounds },
      select: { id: true, occurredAt: true, category: true, amount: true, payments: { select: { method: true, amount: true } } },
    }),
    loadManualReceivablePeriod(db, storeId, dateFrom, dateTo),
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
        invoiceDate: true, createdAt: true, status: true, paymentMethod: true,
        total: true, amountPaid: true, change: true, offlineSyncMetadata: true,
        payments: { select: { method: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        debtPaymentLogs: { select: { paymentMethod: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    }),
  ]);

  const expenseCategories = new Map<string, { label: string; cents: number; count: number; incompleteCount: number }>();
  const addExpense = (label: string, cents: number, incomplete = false) => {
    const category = expenseCategories.get(label) ?? { label, cents: 0, count: 0, incompleteCount: 0 };
    category.cents += cents;
    category.count++;
    if (incomplete) category.incompleteCount++;
    expenseCategories.set(label, category);
  };
  for (const row of expenseSnapshot?.data ?? []) {
    const label = row.customCategory?.name ?? expenseCategoryLabel(row.reportCategory ? `report:${row.reportCategory}` : row.category);
    addExpense(label, Math.round(toNumber(row.amount) * 100) - Math.round(toNumber(row.changeAmount) * 100), row.hasMissingCostSnapshot);
  }
  for (const row of expenseSnapshot?.payables.payments ?? []) {
    const label = row.category ? expenseCategoryLabel(`report:${row.category}`) : "Belum ditentukan";
    addExpense(`Pembayaran utang pemasok · ${label}`, row.amountCents);
  }
  const expenseGroups = [...expenseCategories.values()];

  const summaryCatalog = includeSummaryCatalog
    ? buildReportSummaryCatalog(await db.productSubcategory.findMany({
        select: { group: true, name: true, legacyCategory: { select: { name: true } } },
      }))
    : undefined;

  return {
    ...buildFinancialReport({
      dateFrom,
      dateTo,
      collectionTransactions,
      balanceTransactions,
      balanceManualReceivables,
      manualIncome,
      manualReceivables,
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
        type: logRow.type,
        reason: logRow.reason,
        quantity: toNumber(logRow.quantity),
        unitCost:
          logRow.unitCost === null || logRow.unitCost === undefined
            ? null
            : toNumber(logRow.unitCost),
        createdAt: logRow.createdAt,
      })),
      expenseSummary: expenseSnapshot && {
        amount: expenseGroups.reduce((sum, row) => sum + row.cents, 0) / 100,
        changeAmount: 0,
        entryCount: expenseGroups.reduce((sum, row) => sum + row.count, 0),
        incompleteCount: expenseGroups.reduce((sum, row) => sum + row.incompleteCount, 0),
        categories: expenseGroups.map(({ cents, ...row }) => ({ ...row, amount: cents / 100 }))
          .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, "id")),
      },
      debtPayments: debtPayments.map((payment) => ({
        ...payment,
        amount: toNumber(payment.amount),
      })),
    }),
    ...(summaryCatalog ? { summaryCatalog } : {}),
  };
}
