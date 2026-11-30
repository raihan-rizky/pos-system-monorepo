import { netInitialPayments } from "@/features/customer-debt/helpers/net-initial-payments";
import { allocateIncomeItems, incomeClassification, incomeItemClassification, type IncomeItem } from "./income-categories";
import { buildIncomePeriod, type ReceiptContribution } from "./income-period";
import type { DailyManualIncome } from "./daily-income";
import { buildReportPeriodBalances, type ReportBalanceManualReceivable, type ReportBalanceTransaction } from "./report-period-balances";
import { financialReportReceiptType, type ReportEvidenceRow, type ReportEvidenceSink } from "./report-evidence";

type NullableNumber = number | string | null | undefined;

export type FinancialReportPreset = "today" | "7d" | "30d" | "month";

export type FinancialReportTransaction = {
  id: string;
  invoiceNumber: string | null;
  createdAt: Date;
  invoiceDate?: Date;
  status: string;
  paymentMethod: string;
  total: NullableNumber;
  tax?: NullableNumber;
  amountPaid: NullableNumber;
  change?: NullableNumber;
  discount: NullableNumber;
  transactionCategory?: string | null;
  printingSubcategory?: string | null;
  printingReceipt?: { subcategory?: string | null } | null;
  customerId?: string | null;
  salespersonId?: string | null;
  salesName?: string | null;
  salesperson?: { name?: string | null } | null;
  payments?: Array<{
    method: string;
    amount: NullableNumber;
    createdAt: Date;
  }>;
  debtPaymentLogs?: Array<{
    id: string;
    amount?: NullableNumber;
    paymentMethod?: string;
    createdAt?: Date;
  }>;
  items: Array<{
    productId?: string | null;
    productName: string;
    quantity: NullableNumber;
    subtotal: NullableNumber;
    unitCost: NullableNumber;
    printingServiceId?: string | null;
    product?: IncomeItem["product"];
  }>;
};

export type FinancialReportCollection = Pick<FinancialReportTransaction,
  "id" | "createdAt" | "invoiceDate" | "status" | "paymentMethod" | "total" | "amountPaid" | "change" | "payments" | "debtPaymentLogs" | "salespersonId" | "salesName" | "salesperson">;

export type FinancialReportDebtPayment = {
  transactionId: string;
  paymentMethod: string;
  amount: NullableNumber;
  createdAt: Date;
  transaction?: {
    invoiceDate?: Date;
    salesName?: string | null;
    salesperson?: { name?: string | null } | null;
  } | null;
};

export type FinancialReportShift = {
  id: string;
  cashier?: { name?: string | null } | null;
  openedAt: Date;
  closedAt?: Date | null;
  openingBalance: NullableNumber;
  expectedBalance?: NullableNumber;
  closingBalance?: NullableNumber;
  discrepancy?: NullableNumber;
  status: string;
};

export type FinancialReport = ReturnType<typeof buildFinancialReport>;

export type FinancialReportInventoryLog = {
  id?: string;
  type: "IN" | "OUT" | "ADJUSTMENT";
  reason:
    | "WASTE"
    | "USAGE"
    | "OPNAME"
    | "MANUAL_ADJUSTMENT"
    | "SALE"
    | "SALE_RETURN"
    | "TRANSACTION_RESTORE"
    | "RESTOCK"
    | "SUPPLIER_RETURN"
    | null;
  quantity: NullableNumber;
  unitCost: NullableNumber;
  createdAt?: Date | null;
};

export type FinancialReportExpense = {
  amount: NullableNumber;
  changeAmount: NullableNumber;
  hasMissingCostSnapshot?: boolean;
};

export type FinancialReportExpenseSummary = {
  amount: NullableNumber;
  changeAmount: NullableNumber;
  entryCount: number;
  incompleteCount: number;
  recognitionIncomplete?: boolean;
  categories?: Array<{ label: string; amount: number; count: number; incompleteCount: number }>;
};

export type LossReason =
  | "WASTE"
  | "USAGE"
  | "OPNAME"
  | "MANUAL_ADJUSTMENT"
  | "UNCLASSIFIED";

export type LossBucket = {
  reason: LossReason;
  netValue: number;
  netQuantity: number;
  entryCount: number;
};

export type TrendBucketGranularity = "daily" | "weekly" | "monthly";

export type TrendPoint = {
  bucketKey: string;
  label: string;
  omzet: number;
  customerCount: number;
  cost: number;
  labaKotor: number;
};

export type TrendSeries = {
  granularity: TrendBucketGranularity;
  points: TrendPoint[];
};

const CONFIRMED_STATUSES = new Set(["COMPLETED", "DP"]);

function toNumber(value: NullableNumber): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(parsed) ? Number(parsed) : 0;
}

function dateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(dateKeyValue: string, days: number) {
  const date = new Date(`${dateKeyValue}T00:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

export function buildFinancialReportRange(
  preset: FinancialReportPreset = "today",
  now = new Date(),
) {
  const today = dateKey(now);

  if (preset === "7d") {
    return { dateFrom: addDays(today, -6), dateTo: today };
  }

  if (preset === "30d") {
    return { dateFrom: addDays(today, -29), dateTo: today };
  }

  if (preset === "month") {
    return { dateFrom: `${today.slice(0, 8)}01`, dateTo: today };
  }

  return { dateFrom: today, dateTo: today };
}

const ISO_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Jakarta",
  weekday: "short",
});

const ISO_WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function jakartaDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

function isoWeekKey(date: Date): string {
  const weekdayShort = ISO_WEEKDAY_FORMATTER.format(date);
  const weekdayIndex = ISO_WEEKDAY_INDEX[weekdayShort] ?? 1;
  const { year, month, day } = jakartaDateParts(date);
  // Anchor at the Thursday of the same ISO week (UTC arithmetic — values from Jakarta calendar).
  const anchor = new Date(Date.UTC(year, month - 1, day));
  anchor.setUTCDate(anchor.getUTCDate() + (4 - weekdayIndex));
  const isoYear = anchor.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(
    ((anchor.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

export function pickGranularity(rangeDays: number): TrendBucketGranularity {
  if (rangeDays <= 60) return "daily";
  if (rangeDays <= 180) return "weekly";
  return "monthly";
}

export function bucketKeyForDate(
  date: Date,
  granularity: TrendBucketGranularity,
): string {
  if (granularity === "daily") return dateKey(date);
  if (granularity === "weekly") return isoWeekKey(date);
  return dateKey(date).slice(0, 7);
}

const DAILY_LABEL_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
});

const MONTHLY_LABEL_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  month: "long",
  year: "numeric",
});

function labelForBucket(
  bucketKey: string,
  granularity: TrendBucketGranularity,
): string {
  if (granularity === "daily") {
    return DAILY_LABEL_FORMATTER.format(new Date(`${bucketKey}T00:00:00+07:00`));
  }
  if (granularity === "monthly") {
    return MONTHLY_LABEL_FORMATTER.format(new Date(`${bucketKey}-01T00:00:00+07:00`));
  }
  // weekly: "W21 · 18 Mei" — week number + the Monday's date for context
  const [yearStr, weekStr] = bucketKey.split("-W");
  const isoYear = Number(yearStr);
  const week = Number(weekStr);
  // Find Jan 4th of the ISO year (always in W1), then walk to that week's Monday.
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Weekday =
    ISO_WEEKDAY_INDEX[ISO_WEEKDAY_FORMATTER.format(jan4)] ?? 1;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Weekday - 1));
  const targetMonday = new Date(week1Monday);
  targetMonday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  return `W${String(week).padStart(2, "0")} · ${DAILY_LABEL_FORMATTER.format(targetMonday)}`;
}

function generateTrendBuckets(
  dateFrom: string,
  dateTo: string,
  granularity: TrendBucketGranularity,
): TrendPoint[] {
  const seen = new Set<string>();
  const points: TrendPoint[] = [];
  let cursor = dateFrom;
  while (cursor <= dateTo) {
    const cursorDate = new Date(`${cursor}T12:00:00+07:00`);
    const key = bucketKeyForDate(cursorDate, granularity);
    if (!seen.has(key)) {
      seen.add(key);
      points.push({
        bucketKey: key,
        label: labelForBucket(key, granularity),
        omzet: 0,
        customerCount: 0,
        cost: 0,
        labaKotor: 0,
      });
    }
    cursor = addDays(cursor, 1);
  }
  return points;
}

function rangeDays(dateFrom: string, dateTo: string): number {
  const from = new Date(`${dateFrom}T00:00:00+07:00`);
  const to = new Date(`${dateTo}T00:00:00+07:00`);
  return (
    Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1
  );
}

export function buildFinancialReport({
  dateFrom,
  dateTo,
  transactions,
  shifts,
  inventoryLogs = [],
  expenses = [],
  expenseSummary,
  debtPayments = [],
  collectionTransactions,
  receiptContributions,
  receivableBalance,
  manualIncome = [],
  manualReceivables = [],
  balanceTransactions,
  balanceManualReceivables,
  onEvidence,
  profitScope = "all",
}: {
  dateFrom: string;
  dateTo: string;
  transactions: FinancialReportTransaction[];
  shifts: FinancialReportShift[];
  inventoryLogs?: FinancialReportInventoryLog[];
  expenses?: FinancialReportExpense[];
  expenseSummary?: FinancialReportExpenseSummary;
  debtPayments?: FinancialReportDebtPayment[];
  collectionTransactions?: FinancialReportCollection[];
  receiptContributions?: ReceiptContribution[];
  receivableBalance?: number;
  manualIncome?: DailyManualIncome[];
  manualReceivables?: import("./income-period").IncomePeriodInput["manualReceivables"];
  balanceTransactions?: ReportBalanceTransaction[];
  onEvidence?: ReportEvidenceSink;
  profitScope?: "all" | "ATK";
  balanceManualReceivables?: ReportBalanceManualReceivable[];
}) {
  const paymentMap = new Map<
    string,
    {
      method: string;
      transactionIds: Set<string>;
      revenue: number;
      collected: number;
    }
  >();
  const addPayment = (
    method: string,
    transactionId: string,
    amount: number,
    saleRevenue = 0,
  ) => {
    if (!method || method === "TEMPO") return;
    const payment = paymentMap.get(method) ?? {
      method,
      transactionIds: new Set<string>(),
      revenue: 0,
      collected: 0,
    };
    payment.transactionIds.add(transactionId);
    payment.revenue += saleRevenue;
    payment.collected += amount;
    paymentMap.set(method, payment);
  };
  const productMap = new Map<
    string,
    {
      productId: string | null;
      productName: string;
      quantity: number;
      revenue: number;
      grossProfit: number;
    }
  >();
  const categoryMap = new Map<
    string,
    {
      categoryName: string;
      transactionIds: Set<string>;
      quantity: number;
      revenue: number;
      grossProfit: number;
    }
  >();
  const subcategoryMap = new Map<string, { categoryName: string; subcategoryName: string; transactionIds: Set<string>; revenue: number; grossProfit: number }>();
  const salespersonMap = new Map<
    string,
    {
      name: string;
      transactionCount: number;
      revenue: number;
      collected: number;
      grossProfit: number;
    }
  >();

  let discount = 0;
  let outstandingDp = 0;
  let outstandingTempo = 0;
  let missingCostLineCount = 0;
  let transactionCount = 0;
  let invoiceNetCents = 0;
  let taxCents = 0;
  let manualIncomeCents = 0;
  let salesWithCostCents = 0;
  let recordedCostCents = 0;
  let salesWithoutCostCents = 0;
  let missingItemDetailsCount = 0;
  let missingStockCostCount = 0;
  const receiptCents = { periodInvoices: 0, earlierInvoices: 0, laterInvoices: 0, manualIncome: 0, manualReceivables: 0, unknownInvoiceDate: 0, supplierRefunds: 0 };
  const trackInvoiceReceipt = (amount: number, invoiceDate?: Date) => {
    const issued = invoiceDate ? dateKey(invoiceDate) : undefined;
    const key = !issued ? "unknownInvoiceDate" : issued < dateFrom ? "earlierInvoices" : issued > dateTo ? "laterInvoices" : "periodInvoices";
    receiptCents[key] += Math.round(amount * 100);
  };
  const granularity = pickGranularity(rangeDays(dateFrom, dateTo));
  const trendPoints = generateTrendBuckets(dateFrom, dateTo, granularity);
  const trendIndex = new Map(trendPoints.map(point => [point.bucketKey, point]));

  const confirmedTransactions = transactions.filter((transaction) =>
    CONFIRMED_STATUSES.has(transaction.status),
  );
  const salespersonByTransaction = new Map<string, string>();
  const salesByInvoice = new Map<string, number>();
  const customerInvoiceIds = new Map<string, Set<string>>();
  const customerIdsByBucket = new Map<string, Set<string>>();
  let salesAssignedInvoiceCount = 0;
  const normalizeSalespersonName = (value?: string | null) =>
    value?.trim().replace(/\s+/g, " ") || undefined;
  const salespersonIdentity = (id?: string | null, name?: string | null) => {
    const salespersonId = id?.trim();
    const salespersonName = normalizeSalespersonName(name);
    if (salespersonId) {
      return {
        key: `id:${salespersonId}`,
        name: salespersonName ?? "Sales tanpa nama",
        normalizedName: salespersonName,
        assigned: true,
      };
    }
    if (salespersonName) {
      return {
        key: `name:${salespersonName.toLocaleLowerCase()}`,
        name: salespersonName,
        normalizedName: salespersonName,
        assigned: true,
      };
    }
    return { key: "unassigned", name: "Tanpa sales", normalizedName: undefined, assigned: false };
  };
  for (const transaction of confirmedTransactions) {
    const total = toNumber(transaction.total);
    const tax = toNumber(transaction.tax);
    const netCents = Math.max(0, Math.round(total * 100) - Math.round(tax * 100));
    const net = netCents / 100;
    const amountPaid = Math.min(toNumber(transaction.amountPaid), total);
    const isTempo = transaction.paymentMethod === "TEMPO";
    const normalizedSalesName = normalizeSalespersonName(transaction.salesName)
      ?? normalizeSalespersonName(transaction.salesperson?.name);
    const salesIdentity = salespersonIdentity(transaction.salespersonId, normalizedSalesName);
    let transactionGrossProfit = 0;

    invoiceNetCents += netCents;
    salesByInvoice.set(transaction.id, net);
    taxCents += Math.round(tax * 100);
    discount += toNumber(transaction.discount);
    outstandingDp +=
      transaction.status === "DP" ? Math.max(0, total - amountPaid) : 0;
    outstandingTempo +=
      transaction.status === "COMPLETED" && isTempo
        ? Math.max(0, total - amountPaid)
        : 0;
    transactionCount += 1;
    if (salesIdentity.assigned) salesAssignedInvoiceCount += 1;

    const classification = incomeClassification(transaction);
    const allocations = allocateIncomeItems(net, transaction);
    const itemAmounts = new Map(allocations.filter(row => row.itemIndex !== null).map(row => [row.itemIndex, row.amount]));
    const point = trendIndex.get(bucketKeyForDate(transaction.invoiceDate ?? transaction.createdAt, granularity));
    if (point) point.omzet += net;
    const customerId = transaction.customerId?.trim();
    if (customerId) {
      const invoiceIds = customerInvoiceIds.get(customerId) ?? new Set<string>();
      invoiceIds.add(transaction.id);
      customerInvoiceIds.set(customerId, invoiceIds);
      if (point) {
        const bucketCustomerIds = customerIdsByBucket.get(point.bucketKey) ?? new Set<string>();
        bucketCustomerIds.add(customerId);
        customerIdsByBucket.set(point.bucketKey, bucketCustomerIds);
      }
    }
    const evidenceLines: ReportEvidenceRow["lines"] = onEvidence ? [] : undefined;
    const profitLines: ReportEvidenceRow["lines"] = onEvidence && profitScope === "ATK" ? [] : undefined;
    const salesAllocations: ReportEvidenceRow["salesAllocations"] = profitLines ? [] : undefined;
    // Custom printing services do not have a product or a catalog service ID.
    const hasCustomPrintingLine = profitScope === "ATK" && transaction.transactionCategory === "PERCETAKAN" &&
      transaction.items.some(item => !item.productId && !item.product);
    for (const [itemIndex, item] of transaction.items.entries()) {
      const quantity = toNumber(item.quantity);
      const itemRevenue = itemAmounts.get(itemIndex) ?? 0;
      const itemClassification = incomeItemClassification(transaction, item, hasCustomPrintingLine || undefined, classification);
      const includesProfit = profitScope === "all" || itemClassification.category === "ATK";
      const itemCost =
        item.unitCost === null || item.unitCost === undefined
          ? null
          : Math.round(toNumber(item.unitCost) * quantity * 100) / 100;
      const itemGrossProfit = includesProfit && itemCost !== null ? itemRevenue - itemCost : 0;
      const productKey = item.productId || item.productName;
      const evidenceLine = { label: item.productName, revenue: itemRevenue, cost: itemCost };
      evidenceLines?.push(evidenceLine);
      if (itemRevenue > 0) salesAllocations?.push({ category: itemClassification.category, amount: itemRevenue });

      if (includesProfit) {
        profitLines?.push(evidenceLine);
        if (itemCost === null) {
          missingCostLineCount++;
          salesWithoutCostCents += Math.round(itemRevenue * 100);
        } else {
          salesWithCostCents += Math.round(itemRevenue * 100);
          recordedCostCents += Math.round(itemCost * 100);
          if (point) point.cost += itemCost;
        }
      }
      transactionGrossProfit += itemGrossProfit;

      const product = productMap.get(productKey) ?? {
        productId: item.productId || null,
        productName: item.productName,
        quantity: 0,
        revenue: 0,
        grossProfit: 0,
      };
      product.quantity += quantity;
      product.revenue += itemRevenue;
      product.grossProfit += itemGrossProfit;
      productMap.set(productKey, product);

      const categoryName = itemClassification.category;
      const subcategoryName = itemClassification.subcategory;
      const allocatedRevenue = itemAmounts.get(itemIndex) ?? 0;
      const category = categoryMap.get(categoryName) ?? { categoryName, transactionIds: new Set<string>(), quantity: 0, revenue: 0, grossProfit: 0 };
      category.transactionIds.add(transaction.id);
      category.quantity += quantity;
      category.revenue = (Math.round(category.revenue * 100) + Math.round(allocatedRevenue * 100)) / 100;
      category.grossProfit += itemGrossProfit;
      categoryMap.set(categoryName, category);
      const key = JSON.stringify([categoryName, subcategoryName]);
      const subcategory = subcategoryMap.get(key) ?? { categoryName, subcategoryName, transactionIds: new Set<string>(), revenue: 0, grossProfit: 0 };
      subcategory.transactionIds.add(transaction.id);
      subcategory.revenue = (Math.round(subcategory.revenue * 100) + Math.round(allocatedRevenue * 100)) / 100;
      subcategory.grossProfit += itemGrossProfit;
      subcategoryMap.set(key, subcategory);
    }

    const missingProfitDetails = allocations[0]?.itemIndex === null && netCents > 0 &&
      (profitScope === "all" || classification.category === "ATK");
    if (allocations[0]?.itemIndex === null) {
      salesAllocations?.push(allocations[0]);
      if (missingProfitDetails) {
        missingItemDetailsCount++;
        salesWithoutCostCents += netCents;
      }
      const category = categoryMap.get(classification.category) ?? { categoryName: classification.category, transactionIds: new Set<string>(), quantity: 0, revenue: 0, grossProfit: 0 };
      category.transactionIds.add(transaction.id);
      category.revenue = (Math.round(category.revenue * 100) + netCents) / 100;
      categoryMap.set(classification.category, category);
      const key = JSON.stringify([classification.category, classification.subcategory]);
      const subcategory = subcategoryMap.get(key) ?? { categoryName: classification.category, subcategoryName: classification.subcategory, transactionIds: new Set<string>(), revenue: 0, grossProfit: 0 };
      subcategory.transactionIds.add(transaction.id);
      subcategory.revenue = (Math.round(subcategory.revenue * 100) + netCents) / 100;
      subcategoryMap.set(key, subcategory);
    }

    const salesperson = salespersonMap.get(salesIdentity.key) ?? {
      name: salesIdentity.name,
      transactionCount: 0,
      revenue: 0,
      collected: 0,
      grossProfit: 0,
    };
    salesperson.transactionCount += 1;
    salesperson.revenue += net;
    salesperson.grossProfit += transactionGrossProfit;
    salespersonMap.set(salesIdentity.key, salesperson);
    salespersonByTransaction.set(transaction.id, salesIdentity.key);
    if (point) point.labaKotor += transactionGrossProfit;
    onEvidence?.("invoice", {
      id: transaction.id, label: transaction.invoiceNumber || "Nota tanpa nomor",
      date: dateKey(transaction.invoiceDate ?? transaction.createdAt), amount: net, lines: evidenceLines,
      ...(customerId && { customerId }),
      ...(transaction.salespersonId?.trim() && { salespersonId: transaction.salespersonId.trim() }),
      ...(salesIdentity.normalizedName && { salespersonName: salesIdentity.normalizedName }),
      receiptType: financialReportReceiptType(transaction),
      ...(profitLines && { profitLines, salesAllocations }),
      ...(missingProfitDetails && { missingDetails: true }),
    });
  }

  const invoiceDates = new Map(confirmedTransactions.map(transaction => [transaction.id, transaction.invoiceDate ?? transaction.createdAt]));
  const allocatedDebtIds = new Set<string>();
  for (const transaction of collectionTransactions ?? confirmedTransactions) {
    if (!CONFIRMED_STATUSES.has(transaction.status)) continue;
    const ledger = transaction.payments ?? [];
    const debtLogs = transaction.debtPaymentLogs ?? [];
    const debtLedger = debtLogs.flatMap((payment) => payment.amount != null && payment.paymentMethod && payment.createdAt
      ? [{ method: payment.paymentMethod, amount: toNumber(payment.amount), createdAt: payment.createdAt }]
      : []);
    const completeDebtLedger = debtLogs.length > 0 && debtLedger.length === debtLogs.length;
    if (completeDebtLedger) allocatedDebtIds.add(transaction.id);
    const legacy = ledger.length === 0 && !(transaction.debtPaymentLogs?.length) && transaction.paymentMethod !== "TEMPO";
    let payments = legacy ? [{ method: transaction.paymentMethod, amount: Math.min(toNumber(transaction.total), toNumber(transaction.amountPaid)), createdAt: transaction.createdAt }]
      : netInitialPayments(ledger, transaction);
    if (completeDebtLedger) {
      // Initial change was already returned before later settlements arrived.
      // Reduce initial receipts first, then settlements if refunds exceed them;
      // cash-first allocation stays within each group before date filtering.
      const retained = Math.max(0, Math.min(toNumber(transaction.total), toNumber(transaction.amountPaid) - toNumber(transaction.change)));
      const debtTotal = debtLedger.reduce((sum, payment) => sum + (payment.method === "TEMPO" ? 0 : payment.amount), 0);
      const initialLimit = Math.max(0, retained - debtTotal);
      const debtLimit = Math.min(debtTotal, retained);
      payments = [
        ...netInitialPayments(ledger, { total: initialLimit, amountPaid: initialLimit }),
        ...netInitialPayments(debtLedger, { total: debtLimit, amountPaid: debtLimit }),
      ];
    }
    let received = 0;
    for (const payment of payments) {
      if (payment.method === "TEMPO" || payment.amount <= 0 || dateKey(payment.createdAt) < dateFrom || dateKey(payment.createdAt) > dateTo) continue;
      received += payment.amount;
      trackInvoiceReceipt(payment.amount, transaction.invoiceDate ?? invoiceDates.get(transaction.id));
      addPayment(payment.method, transaction.id, payment.amount, legacy ? salesByInvoice.get(transaction.id) ?? 0 : 0);
    }
    const identity = salespersonIdentity(
      transaction.salespersonId,
      transaction.salesName || transaction.salesperson?.name,
    );
    const key = salespersonByTransaction.get(transaction.id) ?? identity.key;
    const salesperson = salespersonMap.get(key) ?? { name: identity.name, transactionCount: 0, revenue: 0, collected: 0, grossProfit: 0 };
    salesperson.collected += received;
    if (received > 0 || salespersonMap.has(key)) salespersonMap.set(key, salesperson);
  }

  for (const payment of debtPayments) {
    if (
      allocatedDebtIds.has(payment.transactionId) ||
      payment.paymentMethod === "TEMPO" ||
      dateKey(payment.createdAt) < dateFrom ||
      dateKey(payment.createdAt) > dateTo
    ) {
      continue;
    }

    const amount = toNumber(payment.amount);
    trackInvoiceReceipt(amount, payment.transaction?.invoiceDate ?? invoiceDates.get(payment.transactionId));
    addPayment(payment.paymentMethod, payment.transactionId, amount);

    const salespersonName = normalizeSalespersonName(
      payment.transaction?.salesName || payment.transaction?.salesperson?.name,
    );
    const salespersonKey = salespersonByTransaction.get(payment.transactionId)
      ?? (salespersonName ? salespersonIdentity(null, salespersonName).key : undefined);
    if (!salespersonKey) continue;
    const salesperson = salespersonMap.get(salespersonKey) ?? {
      name: salespersonName ?? "Sales tanpa nama",
      transactionCount: 0,
      revenue: 0,
      collected: 0,
      grossProfit: 0,
    };
    salesperson.collected += amount;
    salespersonMap.set(salespersonKey, salesperson);
  }

  // Manual income has no recorded cost; include its receipts without inventing profit.
  for (const entry of receiptContributions ?? []) {
    if (entry.source === "manual") continue;
    if (entry.source === "transaction") {
      trackInvoiceReceipt(entry.amount, entry.invoiceDate);
      const salespersonName = normalizeSalespersonName(entry.salespersonName);
      const salespersonKey = (entry.transactionId ? salespersonByTransaction.get(entry.transactionId) : undefined)
        ?? (salespersonName ? salespersonIdentity(null, salespersonName).key : undefined);
      if (salespersonKey) {
        const salesperson = salespersonMap.get(salespersonKey) ?? {
          name: salespersonName ?? "Sales tanpa nama",
          transactionCount: 0,
          revenue: 0,
          collected: 0,
          grossProfit: 0,
        };
        salesperson.collected += entry.amount;
        salespersonMap.set(salespersonKey, salesperson);
      }
    } else if (entry.source === "supplier-refund") {
      receiptCents.supplierRefunds += Math.round(entry.amount * 100);
    } else {
      receiptCents.manualReceivables += Math.round(entry.amount * 100);
    }
    addPayment(entry.method, entry.transactionId ?? entry.id, entry.amount);
  }
  const manualContributions = receiptContributions
    ? receiptContributions.filter(entry => entry.source === "manual")
    : buildIncomePeriod({ fromDate: dateFrom, toDate: dateTo, transactions: [], manualIncome }).contributions;
  const manualIncomeIds = new Set<string>();
  for (const entry of manualContributions) {
    const entryId = `manual:${entry.manualIncomeId}`;
    manualIncomeIds.add(entryId);
    manualIncomeCents += Math.round(entry.amount * 100);
    receiptCents.manualIncome += Math.round(entry.amount * 100);
    onEvidence?.("manualIncome", { id: entry.id, label: "Pemasukan manual", date: entry.date, amount: entry.amount });
    const point = trendIndex.get(bucketKeyForDate(new Date(`${entry.date}T12:00:00+07:00`), granularity));
    if (point) point.omzet += entry.amount;
    addPayment(entry.method, entryId, entry.amount, entry.amount);
    for (const allocation of entry.allocations) {
      const category = categoryMap.get(allocation.category) ?? { categoryName: allocation.category, transactionIds: new Set<string>(), quantity: 0, revenue: 0, grossProfit: 0 };
      category.transactionIds.add(entryId);
      category.revenue = (Math.round(category.revenue * 100) + Math.round(allocation.amount * 100)) / 100;
      categoryMap.set(allocation.category, category);
      const key = JSON.stringify([allocation.category, allocation.subcategory]);
      const subcategory = subcategoryMap.get(key) ?? { categoryName: allocation.category, subcategoryName: allocation.subcategory, transactionIds: new Set<string>(), revenue: 0, grossProfit: 0 };
      subcategory.transactionIds.add(entryId);
      subcategory.revenue = (Math.round(subcategory.revenue * 100) + Math.round(allocation.amount * 100)) / 100;
      subcategoryMap.set(key, subcategory);
    }
  }

  for (const entry of buildIncomePeriod({ fromDate: dateFrom, toDate: dateTo, transactions: [], manualIncome: [], manualReceivables }).contributions) {
    receiptCents.manualReceivables += Math.round(entry.amount * 100);
    addPayment(entry.method, entry.id, entry.amount);
  }

  const lossBucketMap = new Map<LossReason, LossBucket>();
  let lossStokNet = 0;
  let lossStokUnclassifiedCount = 0;

  for (const log of inventoryLogs) {
    const quantity = toNumber(log.quantity);
    const signedQty =
      log.type === "OUT" ? quantity : log.type === "IN" ? -quantity : quantity;
    const unitCost =
      log.unitCost === null || log.unitCost === undefined
        ? null
        : toNumber(log.unitCost);
    const value = unitCost === null ? 0 : Math.round(signedQty * unitCost * 100) / 100;

    const reasonKey: LossReason | null =
      log.reason === "WASTE" ||
      log.reason === "USAGE" ||
      log.reason === "OPNAME" ||
      log.reason === "MANUAL_ADJUSTMENT"
        ? log.reason
        : log.reason === null
          ? "UNCLASSIFIED"
          : null;

    if (reasonKey === null) continue;

    if (reasonKey === "UNCLASSIFIED") lossStokUnclassifiedCount += 1;
    if (unitCost === null && signedQty !== 0) missingStockCostCount++;
    if (onEvidence && log.id && log.createdAt && (unitCost !== null || signedQty !== 0)) {
      onEvidence("stockLoss", { id: log.id, label: "Penyesuaian stok", date: dateKey(log.createdAt), amount: unitCost === null ? null : value });
    }

    lossStokNet += value;

    const bucket = lossBucketMap.get(reasonKey) ?? {
      reason: reasonKey,
      netValue: 0,
      netQuantity: 0,
      entryCount: 0,
    };
    bucket.netValue += value;
    bucket.netQuantity += signedQty;
    bucket.entryCount += 1;
    lossBucketMap.set(reasonKey, bucket);

    if (profitScope === "all" && log.createdAt) {
      const logKey = bucketKeyForDate(log.createdAt, granularity);
      const logPoint = trendIndex.get(logKey);
      if (logPoint) {
        logPoint.cost += value;
        logPoint.labaKotor -= value;
      }
    }
  }

  for (const point of trendPoints) {
    point.omzet = Math.round(point.omzet * 100) / 100;
    point.cost = Math.round(point.cost * 100) / 100;
    point.labaKotor = Math.round(point.labaKotor * 100) / 100;
  }

  const reportShifts = shifts.map((shift) => ({
    id: shift.id,
    cashierName: shift.cashier?.name || "Kasir",
    openedAt: shift.openedAt.toISOString(),
    closedAt: shift.closedAt ? shift.closedAt.toISOString() : null,
    openingBalance: toNumber(shift.openingBalance),
    expectedBalance: toNumber(shift.expectedBalance),
    closingBalance: toNumber(shift.closingBalance),
    discrepancy: toNumber(shift.discrepancy),
    status: shift.status,
  }));

  const revenue = (invoiceNetCents + manualIncomeCents) / 100;
  const collected = Object.values(receiptCents).reduce((sum, amount) => sum + amount, 0) / 100;
  const profitStockLoss = profitScope === "all" ? Math.round(lossStokNet * 100) : 0;
  const grossProfitNet = (salesWithCostCents - recordedCostCents - profitStockLoss) / 100;
  const marginRevenue = profitScope === "ATK" ? salesWithCostCents / 100 : revenue;
  const balances = balanceTransactions ? buildReportPeriodBalances(dateFrom, dateTo, balanceTransactions, balanceManualReceivables) : undefined;
  const closingReceivables = balances?.receivables?.closing ?? receivableBalance;
  const expenseTotal = expenseSummary
    ? toNumber(expenseSummary.amount) - toNumber(expenseSummary.changeAmount)
    : expenses.reduce(
        (sum, expense) =>
          sum +
          Math.max(0, toNumber(expense.amount) - toNumber(expense.changeAmount)),
        0,
      );
  const expenseEntryCount = expenseSummary?.entryCount ?? expenses.length;
  const incompleteExpenseCount =
    expenseSummary?.incompleteCount ??
    expenses.filter((expense) => expense.hasMissingCostSnapshot).length;
  const transactingCustomerCount = customerInvoiceIds.size;
  const repeatCustomerCount = [...customerInvoiceIds.values()].filter(invoiceIds => invoiceIds.size > 1).length;
  const customerInvoiceCount = [...customerInvoiceIds.values()].reduce((count, invoiceIds) => count + invoiceIds.size, 0);
  const topSalesperson = [...salespersonMap.values()]
    .filter(salesperson => salesperson.transactionCount > 0)
    .sort((a, b) => b.revenue - a.revenue)[0];
  for (const point of trendPoints) {
    point.customerCount = customerIdsByBucket.get(point.bucketKey)?.size ?? 0;
  }

  return {
    dateFrom,
    dateTo,
    details: {
      sales: { invoiceNet: invoiceNetCents / 100, tax: taxCents / 100, discount: Math.round(discount * 100) / 100, manual: manualIncomeCents / 100 },
      collections: {
        periodInvoices: receiptCents.periodInvoices / 100,
        earlierInvoices: receiptCents.earlierInvoices / 100,
        laterInvoices: receiptCents.laterInvoices / 100,
        manualIncome: receiptCents.manualIncome / 100,
        manualReceivables: receiptCents.manualReceivables / 100,
        unknownInvoiceDate: receiptCents.unknownInvoiceDate / 100,
        ...(receiptCents.supplierRefunds ? { supplierRefunds: receiptCents.supplierRefunds / 100 } : {}),
      },
      profit: { salesWithCost: salesWithCostCents / 100, recordedCost: recordedCostCents / 100, salesWithoutCost: salesWithoutCostCents / 100, missingItemDetailsCount, missingStockCostCount },
      expenseCategories: expenseSummary?.categories ?? [],
      ...balances,
    },
    summary: {
      transactionCount,
      transactingCustomerCount,
      repeatCustomerCount,
      repeatCustomerRate: transactingCustomerCount > 0 ? repeatCustomerCount / transactingCustomerCount : null,
      customerCoverageRate: transactionCount > 0 ? customerInvoiceCount / transactionCount : null,
      salesAssignedRate: transactionCount > 0 ? salesAssignedInvoiceCount / transactionCount : null,
      topSalespersonContribution: invoiceNetCents > 0 ? (topSalesperson?.revenue ?? 0) / (invoiceNetCents / 100) : null,
      manualIncomeCount: manualIncomeIds.size,
      revenue,
      collected,
      grossProfit: grossProfitNet,
      grossMargin: marginRevenue > 0 ? grossProfitNet / marginRevenue : 0,
      discount,
      outstandingDp: balances?.outstandingDp.closing ?? outstandingDp,
      outstandingTempo,
      ...(closingReceivables === undefined ? {} : { receivableBalance: closingReceivables }),
      shiftDiscrepancy: reportShifts.reduce(
        (sum, shift) => sum + shift.discrepancy,
        0,
      ),
      missingCostLineCount,
      lossStokNet,
      lossStokUnclassifiedCount,
      expenseTotal,
      expenseEntryCount,
      incompleteExpenseCount,
      ...(expenseSummary?.recognitionIncomplete ? { expenseRecognitionIncomplete: true } : {}),
      estimatedNetProfit: profitScope === "all" ? grossProfitNet - expenseTotal : null,
    },
    paymentMethods: [...paymentMap.values()]
      .map(({ transactionIds, ...payment }) => ({
        ...payment,
        transactionCount: transactionIds.size,
      }))
      .sort((a, b) => a.method.localeCompare(b.method)),
    topProducts: [...productMap.values()].sort((a, b) => b.revenue - a.revenue),
    categories: [...categoryMap.values()]
      .map(({ transactionIds, ...category }) => ({
        ...category,
        transactionCount: transactionIds.size,
      }))
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName)),
    subcategories: [...subcategoryMap.values()]
      .map(({ transactionIds, ...row }) => ({ ...row, transactionCount: transactionIds.size }))
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.subcategoryName.localeCompare(b.subcategoryName)),
    salespersons: [...salespersonMap.values()].sort(
      (a, b) => b.revenue - a.revenue,
    ),
    shifts: reportShifts,
    lossStok: [...lossBucketMap.values()],
    trend: {
      granularity,
      points: trendPoints,
    } satisfies TrendSeries,
  };
}
