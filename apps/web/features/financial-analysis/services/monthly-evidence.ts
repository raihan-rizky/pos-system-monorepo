import { db } from "@pos/db";
import { loadFinancialReport } from "@/features/financial-report/services/financial-report";
import { loadIncomePeriod } from "@/features/financial-report/services/daily-income";
import { getMonthlyFinancialReport } from "@/features/financial-report/services/monthly-report";
import { financialReportReceiptType, type ReportEvidenceKind, type ReportEvidenceRow } from "@/features/financial-report/helpers/report-evidence";
import type { ReportPeriodBalance } from "@/features/financial-report/helpers/report-period-balances";
import { loadRecognizedExpenses } from "@/features/keuangan/services/recognized-finance";
import type { FinancialDateRange, FinancialWeekPoint } from "../contracts";
import {
  getMonthlyAnalysisRanges, CURRENT_MONTHLY_AREAS, CURRENT_MONTHLY_AREA_METRICS, type MonthlyMetricKey, type MonthlyMetrics,
  type MonthlySource, type MonthlySourceGroup, type MonthlySourceKind, type MonthlySourceRow, type MonthlySources, type MonthlyUnit,
} from "../monthly-contracts";

type Ranges = ReturnType<typeof getMonthlyAnalysisRanges>;
type AuditRows = Record<ReportEvidenceKind, ReportEvidenceRow[]>;

const round = (amount: number) => Math.round(amount * 100) / 100;
const total = (amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;
const rowTotal = (rows: MonthlySourceRow[]) => total(rows.map(row => row.value ?? 0));
const through = <T extends { date: string }>(rows: T[], to: string) => rows.filter(row => row.date <= to);
const endOfDay = (day: string) => new Date(`${day}T23:59:59.999+07:00`);

function checkpoints(range: FinancialDateRange) {
  const days = Number(range.dateTo.slice(8));
  const month = range.dateFrom.slice(0, 8);
  const dayKey = (day: number) => month + String(day).padStart(2, "0");
  return Array.from({ length: Math.ceil(days / 7) }, (_, index) => ({
    dateFrom: dayKey(1 + index * 7), dateTo: dayKey(Math.min((index + 1) * 7, days)),
  }));
}

function sourceRow(row: ReportEvidenceRow, value = row.amount, invoice = false, manualKind: MonthlySourceKind = "MANUAL"): MonthlySourceRow {
  return {
    id: row.id, date: row.date, label: row.label, value,
    ...(invoice || row.invoiceId ? { invoiceId: row.invoiceId ?? row.id } : {}),
    kind: row.receiptType ?? (invoice || row.invoiceId ? "UNKNOWN" : manualKind),
  };
}

function group(label: string, rows: MonthlySourceRow[], range?: FinancialDateRange): MonthlySourceGroup {
  return { label, rows, ...(range && { range }) };
}

async function reportWithSources(storeId: string, range: FinancialDateRange, balanceDates: string[] = []) {
  const rows: AuditRows = { invoice: [], manualIncome: [], stockLoss: [], expense: [], receivable: [] };
  const balances = new Map<string, ReportPeriodBalance | undefined>();
  const report = await loadFinancialReport(storeId, range.dateFrom, range.dateTo, {
    includeExpenses: true,
    profitScope: "ATK",
    canReadReceivableBalance: balanceDates.length > 0,
    onEvidence: (kind, row) => rows[kind].push(row),
    ...(balanceDates.length && { balanceCheckpoints: { dates: balanceDates, onPoint: (date, balance) => balances.set(date, balance) } }),
  });
  return { report, rows, balances };
}

function salesGroups(rows: AuditRows, range: FinancialDateRange, label?: string) {
  const invoices = rows.invoice.map(row => sourceRow(row, row.amount, true));
  const manual = rows.manualIncome.map(row => sourceRow(row, row.amount, false, "MANUAL_INCOME"));
  return label
    ? [group(label, [...invoices, ...manual], range)]
    : [group("Nota penjualan", invoices, range), group("Pemasukan manual", manual, range)];
}

function largestMovement(
  current: Array<{ category: string; amount: number }>,
  previous: Array<{ category: string; amount: number }>,
) {
  const amounts = new Map<string, { current: number; previous: number }>();
  for (const [period, rows] of [["current", current], ["previous", previous]] as const) {
    for (const { category, amount } of rows) {
      const entry = amounts.get(category) ?? { current: 0, previous: 0 };
      entry[period] += Math.round(amount * 100);
      amounts.set(category, entry);
    }
  }
  return [...amounts].map(([category, values]) => ({
    category, current: values.current / 100, previous: values.previous / 100,
    change: (values.current - values.previous) / 100,
  })).filter(entry => entry.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.category.localeCompare(b.category, "id"))[0];
}

function countCustomers(invoices: ReportEvidenceRow[]) {
  const byCustomer = new Map<string, Set<string>>();
  for (const row of invoices) {
    if (!row.customerId) continue;
    const ids = byCustomer.get(row.customerId) ?? new Set<string>();
    ids.add(row.id);
    byCustomer.set(row.customerId, ids);
  }
  return byCustomer;
}

async function cashSources(storeId: string, range: FinancialDateRange, now: Date) {
  const [income, { actualCash }] = await Promise.all([
    loadIncomePeriod(storeId, range.dateFrom, range.dateTo, { now, initialPaymentDate: "received", includeSupplierRefunds: false }),
    loadRecognizedExpenses(storeId, range.dateFrom.slice(0, 7), now, true, undefined, { includeActualCash: true, includeActualCashSources: true }),
  ]);
  const received = new Map<string, MonthlySourceRow & { value: number }>();
  for (const row of income.contributions) {
    const reference = row.transactionId || row.manualIncomeId || row.manualReceivableId || row.id;
    const label = row.transactionId ? "Penerimaan nota" : row.source === "manual" ? "Pemasukan manual" : "Pembayaran piutang manual";
    const id = `${reference}:${row.date}`;
    const pending = received.get(id);
    if (pending) pending.value = round(pending.value + row.amount);
    else received.set(id, {
      id, label, date: row.date, value: row.amount,
      kind: row.transactionId ? "UNKNOWN" : row.source === "manual" ? "MANUAL_INCOME" : "MANUAL_RECEIVABLE",
      ...(row.transactionId && { invoiceId: row.transactionId }),
    });
  }

  const paidRows: Array<MonthlySourceRow & { value: number }> = (actualCash?.sources ?? []).map(row => {
    if (row.label !== "Transfer pembelian manual") return { ...row };
    const { invoiceId: _invoiceId, ...transfer } = row;
    return { ...transfer, kind: "MANUAL_TRANSFER" };
  });
  const linkedRows = [...received.values(), ...paidRows].filter(row => row.invoiceId);
  const invoiceIds = [...new Set(linkedRows.map(row => row.invoiceId!))];
  const byId = new Map<string, { number: string | null; kind: MonthlySourceKind }>();
  for (let offset = 0; offset < invoiceIds.length; offset += 500) {
    const invoices = await db.transaction.findMany({
      where: { storeId, id: { in: invoiceIds.slice(offset, offset + 500) } },
      select: { id: true, invoiceNumber: true, transactionCategory: true, printingSubcategory: true, printingReceipt: { select: { subcategory: true } } },
    });
    for (const invoice of invoices) byId.set(invoice.id, { number: invoice.invoiceNumber, kind: financialReportReceiptType(invoice) });
  }
  for (const row of linkedRows) {
    const invoice = byId.get(row.invoiceId!);
    row.label = invoice?.number ?? row.label;
    row.kind = invoice?.kind ?? "UNKNOWN";
  }
  const refunds = (actualCash?.refunds ?? []).map(({ date, total: value }) => ({
    id: `refund:${date}`, date, value, label: "Pengembalian dana pemasok",
  }));
  if (total(paidRows.map(row => row.value)) !== total((actualCash?.daily ?? []).map(row => row.total))) {
    throw new Error("Rincian kas keluar belum cocok dengan total laporan.");
  }
  return {
    incoming: [...received.values(), ...refunds], outgoing: paidRows,
    incomplete: !actualCash || actualCash.incomplete,
    unconfirmedDates: actualCash?.unconfirmedDates ?? [],
  };
}

export async function loadMonthlyEvidence(storeId: string, ranges: Ranges, now: Date) {
  const { current, comparison } = ranges;
  const dates = checkpoints(current);
  const [year, month] = current.dateFrom.split("-").map(Number);
  const [currentData, previousSales, cash, supplierSnapshots] = await Promise.all([
    reportWithSources(storeId, current, dates.map(day => day.dateTo)),
    comparison && reportWithSources(storeId, comparison.previous),
    cashSources(storeId, current, now),
    Promise.all(dates.map(point => getMonthlyFinancialReport(
      storeId, year, month, point.dateTo === current.dateTo ? now : endOfDay(point.dateTo), { basis: "supplier-closing" },
    ))),
  ]);

  const { report, rows, balances } = currentData;
  const { summary, details } = report;
  const metrics: MonthlyMetrics = {};
  const sources: MonthlySources = {};
  function add(key: MonthlyMetricKey, label: string, value: number | null | undefined, groups: MonthlySourceGroup[],
    breakdown: MonthlySource["breakdown"] = [], notes: string[] = [], unit: MonthlyUnit = "IDR") {
    if (value == null) return;
    metrics[key] = { label, value, unit };
    sources[key] = { groups, breakdown, notes };
  }

  if (total([...rows.invoice, ...rows.manualIncome].map(row => row.amount ?? 0)) !== summary.revenue
    || total(rows.expense.map(row => row.amount ?? 0)) !== summary.expenseTotal) {
    throw new Error("Sumber angka belum cocok dengan ringkasan laporan.");
  }

  const customerInvoices = rows.invoice.filter(row => row.customerId);
  const customers = countCustomers(customerInvoices);
  const repeats = new Set([...customers].filter(([, ids]) => ids.size > 1).map(([id]) => id));
  const customerGroups = [group("Nota terkait pelanggan", customerInvoices.map(row => sourceRow(row, row.amount, true)))];
  if (rows.invoice.length) add("customerCount", "Pelanggan bertransaksi", customers.size, customerGroups, [
    { label: "Pelanggan unik", value: customers.size, unit: "count" },
    { label: "Nota dengan pelanggan terdaftar", value: customerInvoices.length, unit: "count" },
    { label: "Nota tanpa pelanggan terdaftar", value: rows.invoice.length - customerInvoices.length, unit: "count" },
  ], ["Satu pelanggan dihitung sekali meskipun punya beberapa nota."], "count");
  if (customers.size) add("repeatCustomerRate", "Pelanggan belanja berulang", round(repeats.size / customers.size * 100),
    [group("Nota pelanggan yang belanja kembali", customerInvoices.filter(row => repeats.has(row.customerId!)).map(row => sourceRow(row, row.amount, true)))], [
      { label: "Pelanggan dengan beberapa nota", value: repeats.size, unit: "count" },
      { label: "Semua pelanggan bertransaksi", value: customers.size, unit: "count" },
    ], ["Pelanggan berulang memiliki minimal dua nota berbeda dalam periode yang sama."], "percent");
  const previousCustomers = previousSales && countCustomers(previousSales.rows.invoice);
  if (comparison && previousSales && previousCustomers?.size) {
    const currentComparable = through(customerInvoices, comparison.current.dateTo);
    const count = countCustomers(currentComparable).size;
    add("customerChange", "Perubahan jumlah pelanggan", round((count - previousCustomers.size) / previousCustomers.size * 100), [
      group("Periode bulan ini", currentComparable.map(row => sourceRow(row, row.amount, true)), comparison.current),
      group("Periode setara bulan lalu", previousSales.rows.invoice.filter(row => row.customerId).map(row => sourceRow(row, row.amount, true)), comparison.previous),
    ], [
      { label: "Pelanggan periode berjalan", value: count, unit: "count" },
      { label: "Pelanggan periode pembanding", value: previousCustomers.size, unit: "count" },
    ], [], "percent");
  }

  const assignments = new Map<string, ReportEvidenceRow[]>();
  const unassigned: ReportEvidenceRow[] = [];
  for (const row of rows.invoice) {
    const key = row.salespersonId || row.salespersonName?.trim().toLocaleLowerCase("id");
    if (!key) {
      unassigned.push(row);
      continue;
    }
    const list = assignments.get(key) ?? [];
    list.push(row);
    assignments.set(key, list);
  }
  const assigned = [...assignments.values()].flat();
  if (rows.invoice.length) add("salesAssignedRate", "Nota dengan Sales", round(assigned.length / rows.invoice.length * 100), [
    group("Nota dengan Sales", assigned.map(row => sourceRow(row, row.amount, true))),
    group("Nota tanpa Sales", unassigned.map(row => sourceRow(row, row.amount, true))),
  ], [
    { label: "Nota dengan Sales", value: assigned.length, unit: "count" },
    { label: "Semua nota penjualan", value: rows.invoice.length, unit: "count" },
  ], [], "percent");
  const topSales = [...assignments].map(([key, invoices]) => ({
    key, invoices, revenue: total(invoices.map(row => row.amount ?? 0)),
  })).sort((a, b) => b.revenue - a.revenue || a.key.localeCompare(b.key))[0];
  if (topSales && details.sales.invoiceNet > 0 && topSales.revenue > 0) {
    const groups = [group("Nota Sales teratas", topSales.invoices.map(row => sourceRow(row, row.amount, true)))];
    const breakdown = [
      { label: "Omzet Sales teratas", value: topSales.revenue, unit: "IDR" as const },
      { label: "Omzet semua nota", value: details.sales.invoiceNet, unit: "IDR" as const },
    ];
    add("topSalesRevenue", "Omzet Sales teratas", topSales.revenue, groups, breakdown);
    add("topSalesShare", "Kontribusi Sales teratas", round(topSales.revenue / details.sales.invoiceNet * 100), groups, breakdown, [], "percent");
  }

  if (rows.invoice.length || rows.manualIncome.length) {
    const allSales = salesGroups(rows, current);
    add("revenue", "Omzet bulan ini", summary.revenue, allSales, [
      { label: "Penjualan nota setelah diskon, sebelum pajak", value: details.sales.invoiceNet },
      { label: "Pemasukan manual", value: details.sales.manual },
      { label: "Omzet", value: summary.revenue },
    ]);
    add("transactionCount", "Jumlah nota", summary.transactionCount,
      [group("Nota penjualan", rows.invoice.map(row => sourceRow(row, 1, true)))], [], [], "count");
    add("manualIncome", "Pemasukan manual", details.sales.manual, [allSales[1]]);
  }

  const comparedRows = comparison ? {
    ...rows, invoice: through(rows.invoice, comparison.current.dateTo), manualIncome: through(rows.manualIncome, comparison.current.dateTo),
  } : rows;
  const earlier = previousSales?.report.summary.revenue ?? 0;
  if (comparison && previousSales && earlier > 0) {
    const comparableCurrent = total([...comparedRows.invoice, ...comparedRows.manualIncome].map(row => row.amount ?? 0));
    const delta = round(comparableCurrent - earlier);
    const percent = round(delta / earlier * 100);
    add("revenueChange", "Perubahan omzet", percent, [
      ...salesGroups(comparedRows, comparison.current, "Periode bulan ini"),
      ...salesGroups(previousSales.rows, comparison.previous, "Periode setara bulan lalu"),
    ], [
      { label: "Omzet periode ini", value: comparableCurrent }, { label: "Omzet periode pembanding", value: earlier },
      { label: "Selisih omzet", value: delta }, { label: "Selisih dibagi omzet periode pembanding", value: percent, unit: "percent" },
    ], ["Perbandingan menggunakan jumlah hari kalender yang sama."], "percent");
  }

  const buildCategoryRows = (sales: AuditRows, category: string) => sales.invoice.flatMap(row => {
    const allocations = row.salesAllocations?.filter(item => item.category === category) ?? [];
    return allocations.length ? [sourceRow({ ...row, lines: undefined }, total(allocations.map(item => item.amount)), true)] : [];
  });
  const topCategory = largestMovement(rows.invoice.flatMap(row => row.salesAllocations ?? []), []);
  if (topCategory) add("topCategoryRevenue", "Omzet nota · " + topCategory.category, topCategory.current,
    [group("Nota kategori terbesar", buildCategoryRows(rows, topCategory.category), current)]);
  if (comparison && previousSales && earlier > 0) {
    const movement = largestMovement(
      comparedRows.invoice.flatMap(row => row.salesAllocations ?? []),
      previousSales.rows.invoice.flatMap(row => row.salesAllocations ?? []),
    );
    if (movement) add("salesCategoryChange", "Selisih penjualan nota · " + movement.category, movement.change, [
      group("Periode bulan ini", buildCategoryRows(comparedRows, movement.category), comparison.current),
      group("Periode setara bulan lalu", buildCategoryRows(previousSales.rows, movement.category), comparison.previous),
    ], [
      { label: "Penjualan kategori periode ini", value: movement.current },
      { label: "Penjualan kategori periode pembanding", value: movement.previous },
      { label: "Selisih penjualan kategori", value: movement.change },
    ], ["Kategori dengan perubahan nominal terbesar pada penjualan nota."]);
  }

  const expenseCategories = details.expenseCategories ?? [];
  const expenseGroups = expenseCategories.map(category => group(category.label, rows.expense.filter(row => row.label === category.label).map(row => sourceRow(row))));
  const expenseNotes = [
    ...(summary.incompleteExpenseCount ? ["Sebagian pengeluaran belum punya biaya lengkap."] : []),
    ...(summary.expenseRecognitionIncomplete ? ["Riwayat pengeluaran belum lengkap. Rincian hanya memuat pengeluaran yang tersedia."] : []),
  ];
  if (rows.expense.length || summary.expenseRecognitionIncomplete) {
    add("expenses", "Pengeluaran tercatat", summary.expenseRecognitionIncomplete ? null : summary.expenseTotal, expenseGroups,
      expenseCategories.map(category => ({ label: category.label, value: category.amount })), expenseNotes);
    const largest = expenseCategories[0];
    if (!summary.expenseRecognitionIncomplete && largest && largest.amount > 0) {
      add("largestExpense", "Pos terbesar · " + largest.label, largest.amount, [expenseGroups[0]], [], expenseNotes);
      if (!summary.incompleteExpenseCount && summary.expenseTotal > 0) {
        const share = round(largest.amount / summary.expenseTotal * 100);
        add("largestExpenseShare", "Porsi " + largest.label, share, [expenseGroups[0]], [
          { label: "Pengeluaran pada pos terbesar", value: largest.amount },
          { label: "Total pengeluaran tercatat", value: summary.expenseTotal },
          { label: "Porsi pos terbesar", value: share, unit: "percent" },
        ], [], "percent");
      }
    }
  }

  if (comparison && previousSales?.rows.expense.length && !summary.incompleteExpenseCount && !summary.expenseRecognitionIncomplete
    && !previousSales.report.summary.incompleteExpenseCount && !previousSales.report.summary.expenseRecognitionIncomplete) {
    const currentExpenses = through(rows.expense, comparison.current.dateTo);
    const previousExpenses = previousSales.rows.expense;
    const byCategory = (expenses: ReportEvidenceRow[]) => expenses.map(row => ({ category: row.label, amount: row.amount ?? 0 }));
    const forCategory = (expenses: ReportEvidenceRow[], category: string) => expenses.filter(row => row.label === category).map(row => sourceRow(row));
    const movement = largestMovement(byCategory(currentExpenses), byCategory(previousExpenses));
    if (movement) add("expenseCategoryChange", "Selisih pengeluaran · " + movement.category, movement.change, [
      group("Periode bulan ini", forCategory(currentExpenses, movement.category), comparison.current),
      group("Periode setara bulan lalu", forCategory(previousExpenses, movement.category), comparison.previous),
    ], [
      { label: "Pengeluaran kategori periode ini", value: movement.current },
      { label: "Pengeluaran kategori periode pembanding", value: movement.previous },
      { label: "Selisih pengeluaran kategori", value: movement.change },
    ]);
  }

  const cashIn = total(cash.incoming.map(row => row.value));
  const cashOut = total(cash.outgoing.map(row => row.value));
  const incompleteCash = cash.incomplete || cash.unconfirmedDates.length > 0;
  const cashInGroup: MonthlySourceGroup = { ...group("Penerimaan dan pengembalian dana", cash.incoming), moneyTone: "positive" };
  const cashOutGroup: MonthlySourceGroup = { ...group("Pembayaran kas terkonfirmasi", cash.outgoing), moneyTone: "negative" };
  if (cash.incoming.length || cash.outgoing.length) {
    add("cashIn", "Kas masuk", cashIn, [cashInGroup]);
    add("cashOut", "Kas keluar", incompleteCash ? null : cashOut, [cashOutGroup]);
    add("netCash", "Arus kas bersih", incompleteCash ? null : round(cashIn - cashOut), [cashInGroup, cashOutGroup], [
      { label: "Kas masuk", value: cashIn }, { label: "Dikurangi kas keluar", value: cashOut },
      { label: "Arus kas bersih", value: round(cashIn - cashOut) },
    ]);
  }

  const receivables = details.receivables;
  if (receivables?.incompleteCount === 0 && (receivables.closing || receivables.originated || receivables.paid)) {
    const closingRows = rows.receivable.map(row => sourceRow(row, row.amount, false, "MANUAL_RECEIVABLE"));
    if (rowTotal(closingRows) !== receivables.closing) throw new Error("Sumber piutang belum cocok dengan saldo laporan.");
    add("receivables", "Saldo piutang", receivables.closing, [group("Saldo terbuka per nota dan piutang manual", closingRows)], [
      { label: "Saldo awal", value: receivables.opening }, { label: "Piutang baru", value: receivables.originated },
      { label: "Dikurangi pembayaran", value: receivables.paid }, { label: "Saldo piutang", value: receivables.closing },
    ]);
  }
  const supplier = supplierSnapshots.at(-1);
  if (supplier && (supplier.supplierDebts?.length || Object.keys(metrics).length)) {
    add("payables", "Saldo utang pemasok", supplier.supplierDebtIncomplete ? null : supplier.supplierDebtBalance,
      [group("Saldo tagihan pemasok", (supplier.supplierDebts ?? []).map(row => ({
        id: row.id, date: row.date, label: row.supplier || "Utang pemasok", value: row.amount,
      })))]);
  }

  const points: FinancialWeekPoint[] = dates.map((point, index) => {
    const to = point.dateTo;
    const paidIn = through(cash.incoming, to);
    const paidOut = through(cash.outgoing, to);
    const receivable = balances.get(to);
    const debt = supplierSnapshots[index];
    return {
      ...point,
      grossProfit: null,
      netCash: cash.incomplete || cash.unconfirmedDates.some(date => date <= to) || !(paidIn.length || paidOut.length)
        ? null : round(total(paidIn.map(row => row.value)) - total(paidOut.map(row => row.value))),
      receivables: receivable?.incompleteCount === 0 && metrics.receivables ? receivable.closing : null,
      payables: debt.supplierDebtIncomplete || !metrics.payables ? null : debt.supplierDebtBalance,
    };
  });
  const limitedAreas = CURRENT_MONTHLY_AREAS.filter(area =>
    CURRENT_MONTHLY_AREA_METRICS[area].filter(key => metrics[key] !== undefined).length < 2
    || (area === "expenses" && (summary.incompleteExpenseCount > 0 || summary.expenseRecognitionIncomplete))
    || (area === "cashFlow" && incompleteCash));
  return { metrics, sources, points, limitedAreas, dateTo: current.dateTo };
}
