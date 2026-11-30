import { db } from "@pos/db";
import { loadFinancialReport } from "@/features/financial-report/services/financial-report";
import { loadIncomePeriod } from "@/features/financial-report/services/daily-income";
import { getMonthlyFinancialReport } from "@/features/financial-report/services/monthly-report";
import type { ReportEvidenceKind, ReportEvidenceRow } from "@/features/financial-report/helpers/report-evidence";
import type { ReportPeriodBalance } from "@/features/financial-report/helpers/report-period-balances";
import { loadRecognizedExpenses } from "@/features/keuangan/services/recognized-finance";
import type { FinancialDateRange, FinancialWeekPoint } from "../contracts";
import {
  getMonthlyAnalysisRanges, type MonthlyMetricKey, type MonthlyMetrics,
  type MonthlySource, type MonthlySourceGroup, type MonthlySourceRow, type MonthlySources, type MonthlyUnit,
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

function sourceRow(row: ReportEvidenceRow, value = row.amount, invoice = false): MonthlySourceRow {
  return {
    id: row.id, date: row.date, label: row.label, value,
    ...(invoice || row.invoiceId ? { invoiceId: row.invoiceId ?? row.id } : {}),
    ...(row.lines ? { lines: row.lines } : {}),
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
  const manual = rows.manualIncome.map(row => sourceRow(row));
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

function knownProfit(row: ReportEvidenceRow) {
  const costed = row.profitLines?.filter(line => line.cost !== null) ?? [];
  return costed.length ? total(costed.map(line => round(line.revenue - (line.cost ?? 0)))) : null;
}

function uncostedSales(row: ReportEvidenceRow) {
  if (row.missingDetails) return row.amount;
  const lines = row.profitLines?.filter(line => line.cost === null) ?? [];
  return lines.length ? total(lines.map(line => line.revenue)) : null;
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
      ...(row.transactionId && { invoiceId: row.transactionId }),
    });
  }

  const paidRows = actualCash?.sources ?? [];
  const invoiceIds = [...new Set([...received.values(), ...paidRows].flatMap(row => row.invoiceId ? [row.invoiceId] : []))];
  if (invoiceIds.length) {
    const invoices = await db.transaction.findMany({
      where: { storeId, id: { in: invoiceIds } }, select: { id: true, invoiceNumber: true },
    });
    const byId = new Map(invoices.map(row => [row.id, row.invoiceNumber]));
    for (const row of received.values()) if (row.invoiceId) row.label = byId.get(row.invoiceId) ?? "Nota tanpa nomor";
    for (const row of paidRows) if (row.invoiceId) row.label = byId.get(row.invoiceId) ?? row.label;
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
    reportWithSources(storeId, comparison.previous),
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

  const knownRows = rows.invoice.flatMap(row => {
    const value = knownProfit(row);
    return value === null ? [] : [sourceRow({ ...row, lines: row.profitLines?.filter(line => line.cost !== null) }, value, true)];
  });
  const missingRows = rows.invoice.flatMap(row => {
    const value = uncostedSales(row);
    return value === null ? [] : [sourceRow({ ...row, lines: row.profitLines?.filter(line => line.cost === null) }, value, true)];
  }).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  if (total([...rows.invoice, ...rows.manualIncome].map(row => row.amount ?? 0)) !== summary.revenue
    || rowTotal(knownRows) !== summary.grossProfit
    || rowTotal(missingRows) !== details.profit.salesWithoutCost
    || total(rows.expense.map(row => row.amount ?? 0)) !== summary.expenseTotal) {
    throw new Error("Sumber angka belum cocok dengan ringkasan laporan.");
  }
  const profitPartial = Boolean(summary.missingCostLineCount || details.profit.missingItemDetailsCount);
  const profitNotes: string[] = [];
  if (summary.missingCostLineCount || details.profit.missingItemDetailsCount) profitNotes.push("Penjualan ATK tanpa HPP atau rincian item belum masuk hitungan laba.");
  profitNotes.push("Laba Kotor ATK memakai penjualan ATK dengan HPP tercatat.");
  const profitLabel = profitPartial ? "Laba Kotor ATK (parsial)" : "Laba Kotor ATK";
  add("grossProfit", profitLabel, knownRows.length ? summary.grossProfit : null,
    [group("Nota ATK dengan HPP", knownRows), group("Penjualan ATK tanpa HPP", missingRows)],
    [
      { label: "Penjualan ATK dengan HPP", value: details.profit.salesWithCost },
      { label: "Dikurangi HPP tercatat", value: details.profit.recordedCost },
      { label: "Penjualan ATK tanpa HPP", value: details.profit.salesWithoutCost },
      { label: profitLabel, value: summary.grossProfit },
    ], profitNotes);
  if (knownRows.length || missingRows.length) add("missingCostSales", "Penjualan ATK tanpa HPP", details.profit.salesWithoutCost, [group("Nota yang perlu diperiksa", missingRows)]);
  if (rows.invoice.length || rows.manualIncome.length) {
    const allSales = salesGroups(rows, current);
    add("revenue", "Omzet bulan ini", summary.revenue, allSales, [
      { label: "Penjualan nota setelah diskon, sebelum pajak", value: details.sales.invoiceNet },
      { label: "Pemasukan manual", value: details.sales.manual },
      { label: "Omzet", value: summary.revenue },
    ]);
    add("transactionCount", "Jumlah nota", summary.transactionCount,
      [group("Nota penjualan", rows.invoice.map(row => ({ id: row.id, invoiceId: row.id, date: row.date, label: row.label, value: 1 })))], [], [], "count");
    add("manualIncome", "Pemasukan manual", details.sales.manual, [allSales[1]]);
  }

  const comparedRows = {
    ...rows, invoice: through(rows.invoice, comparison.current.dateTo), manualIncome: through(rows.manualIncome, comparison.current.dateTo),
  };
  const earlier = previousSales.report.summary.revenue;
  const comparableCurrent = total([...comparedRows.invoice, ...comparedRows.manualIncome].map(row => row.amount ?? 0));
  if (earlier > 0) {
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

  if (earlier > 0) {
    const buildCategoryRows = (sales: AuditRows, category: string) => sales.invoice.flatMap(row => {
      const allocations = row.salesAllocations?.filter(item => item.category === category) ?? [];
      return allocations.length ? [sourceRow({ ...row, lines: undefined }, total(allocations.map(item => item.amount)), true)] : [];
    });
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

  if (previousSales.rows.expense.length && !summary.incompleteExpenseCount && !summary.expenseRecognitionIncomplete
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
  const cashInGroup = group("Penerimaan dan pengembalian dana", cash.incoming);
  const cashOutGroup = group("Pembayaran kas terkonfirmasi", cash.outgoing);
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
    const closingRows = rows.receivable.map(row => sourceRow(row));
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
    const profitRows = through(knownRows, to);
    const paidIn = through(cash.incoming, to);
    const paidOut = through(cash.outgoing, to);
    const receivable = balances.get(to);
    const debt = supplierSnapshots[index];
    return {
      ...point,
      grossProfit: profitRows.length ? rowTotal(profitRows) : null,
      netCash: cash.incomplete || cash.unconfirmedDates.some(date => date <= to) || !(paidIn.length || paidOut.length)
        ? null : round(total(paidIn.map(row => row.value)) - total(paidOut.map(row => row.value))),
      receivables: receivable?.incompleteCount === 0 && metrics.receivables ? receivable.closing : null,
      payables: debt.supplierDebtIncomplete || !metrics.payables ? null : debt.supplierDebtBalance,
    };
  });
  return { metrics, sources, points, partialProfit: profitPartial, dateTo: current.dateTo };
}
