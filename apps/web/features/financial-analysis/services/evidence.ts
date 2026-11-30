import type { ReportPeriodBalance } from "@/features/financial-report/helpers/report-period-balances";
import { loadIncomePeriod } from "@/features/financial-report/services/daily-income";
import { loadFinancialReport } from "@/features/financial-report/services/financial-report";
import { getMonthlyFinancialReport } from "@/features/financial-report/services/monthly-report";
import { buildIncomeCalculation } from "@/features/keuangan/helpers/income-calculation";
import { calculateNetCashFlow } from "@/features/keuangan/helpers/keuangan-core";
import { loadRecognizedExpenses } from "@/features/keuangan/services/recognized-finance";
import type { FinancialDateRange, FinancialWeekPoint } from "../contracts";
import { getPreviousFinancialRange } from "../date-range";

type Report = Awaited<ReturnType<typeof loadFinancialReport>>;
type DatedAmount = { date: string; total: number };

const LIMITATION_NOTES = {
  profit: "Sebagian omzet atau penyesuaian stok belum memiliki HPP yang lengkap.",
  netProfit: "Sebagian pengeluaran untuk perkiraan laba bersih belum memiliki snapshot biaya yang lengkap.",
  cashOut: "Riwayat pengeluaran kas belum lengkap atau ada pelunasan otomatis yang belum dikonfirmasi.",
  receivables: "Riwayat pembayaran piutang belum cukup untuk memastikan saldo penutup.",
  outstandingDp: "Riwayat pembayaran DP belum cukup untuk memastikan saldo penutup.",
  payables: "Riwayat utang pemasok belum cukup untuk memastikan saldo penutup.",
};
type Limitation = keyof typeof LIMITATION_NOTES;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function compare(current: number | null, previous: number | null) {
  if (current === null || previous === null) return null;
  const amount = round(current - previous);
  return { amount, percent: previous > 0 ? round(amount / previous * 100) : null };
}

function difference(current: number | null, previous: number | null) {
  return current === null || previous === null ? null : round(current - previous);
}

function projectChart(report: Report, atkOnly = false) {
  const { summary, details } = report;
  const hasData = summary.transactionCount > 0 || summary.manualIncomeCount > 0 || report.lossStok.length > 0;
  const profitIncomplete = summary.missingCostLineCount > 0 || details.profit.missingItemDetailsCount > 0
    || (!atkOnly && (details.profit.missingStockCostCount > 0 || details.sales.manual > 0));
  const profitRevenue = atkOnly ? details.profit.salesWithCost : summary.revenue;
  const canCalculateProfit = (atkOnly ? profitRevenue > 0 || details.profit.recordedCost !== 0 : hasData) && !profitIncomplete;
  const revenue = hasData ? summary.revenue : null;
  const grossProfit = canCalculateProfit ? summary.grossProfit : null;
  return {
    hasData, profitIncomplete, revenue, grossProfit,
    costOfGoods: canCalculateProfit ? round(details.profit.recordedCost + (atkOnly ? 0 : summary.lossStokNet)) : null,
    grossMarginPercent: grossProfit !== null && profitRevenue > 0 ? round(grossProfit / profitRevenue * 100) : null,
  };
}

function findLossDay(report: Report) {
  if (report.trend.granularity !== "daily" || !report.trend.points.some(point => point.labaKotor > 0)) return null;
  const lowest = report.trend.points.reduce<(typeof report.trend.points)[number] | undefined>((candidate, point) =>
    point.labaKotor < 0 && (!candidate || point.labaKotor < candidate.labaKotor) ? point : candidate, undefined);
  return lowest
    ? { date: lowest.bucketKey, revenueAllCategories: lowest.omzet, costOfGoodsATK: lowest.cost, grossProfitATK: lowest.labaKotor }
    : null;
}

export async function loadChartEvidence(storeId: string, range: FinancialDateRange): Promise<{ hasData: boolean; data: unknown }> {
  const report = await loadFinancialReport(storeId, range.dateFrom, range.dateTo, { includeExpenses: false, profitScope: "ATK" });
  const current = projectChart(report, true);
  if (!current.hasData) return { hasData: false, data: null };

  const previousRange = getPreviousFinancialRange(range);
  const previous = previousRange ? projectChart(await loadFinancialReport(
    storeId, previousRange.dateFrom, previousRange.dateTo, { includeExpenses: false, profitScope: "ATK" },
  ), true) : null;
  return {
    hasData: true,
    data: {
      unit: "IDR",
      profitScope: "ATK",
      current: { ...range, ...current },
      previous: previous ? { ...previousRange, ...previous } : null,
      change: {
        revenue: compare(current.revenue, previous?.revenue ?? null),
        costOfGoods: compare(current.costOfGoods, previous?.costOfGoods ?? null),
        grossProfit: compare(current.grossProfit, previous?.grossProfit ?? null),
        grossMarginPercentagePoints: difference(current.grossMarginPercent, previous?.grossMarginPercent ?? null),
      },
      lossDay: current.profitIncomplete ? null : findLossDay(report),
      ...(current.profitIncomplete || previous?.profitIncomplete ? { limitationNotes: { profit: "Sebagian penjualan ATK belum punya HPP atau rincian item." } } : {}),
    },
  };
}

function monthsInRange(range: FinancialDateRange): string[] {
  const months: string[] = [];
  const cursor = new Date(`${range.dateFrom.slice(0, 7)}-01T00:00:00Z`);
  const last = new Date(`${range.dateTo.slice(0, 7)}-01T00:00:00Z`);
  for (; cursor <= last; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
    months.push(cursor.toISOString().slice(0, 7));
  }
  return months;
}

function endOfWibDay(date: string): Date {
  return new Date(`${date}T23:59:59.999+07:00`);
}

function inRange(date: string, range: FinancialDateRange): boolean {
  return date >= range.dateFrom && date <= range.dateTo;
}

function sumDays(rows: DatedAmount[], range: FinancialDateRange): number {
  return rows.reduce((cents, row) => inRange(row.date, range) ? cents + Math.round(row.total * 100) : cents, 0) / 100;
}

function hasBalanceActivity(balance?: ReportPeriodBalance): boolean {
  return Boolean(balance && (balance.opening || balance.originated || balance.paid || balance.closing || balance.incompleteCount));
}

async function loadWeekReport(storeId: string, range: FinancialDateRange) {
  const [year, month] = range.dateTo.split("-").map(Number);
  const [report, suppliers] = await Promise.all([
    loadFinancialReport(storeId, range.dateFrom, range.dateTo, { canReadReceivableBalance: true }),
    getMonthlyFinancialReport(storeId, year, month, endOfWibDay(range.dateTo), { basis: "supplier-closing" }),
  ]);
  return { report, suppliers };
}

export async function loadWeeklyEvidence(storeId: string, weeks: FinancialDateRange[]): Promise<{
  hasData: boolean; points: FinancialWeekPoint[]; data: unknown;
}> {
  const first = weeks[0];
  const latest = weeks.at(-1);
  if (!first || !latest) return { hasData: false, points: [], data: null };

  const span = { dateFrom: first.dateFrom, dateTo: latest.dateTo };
  const now = endOfWibDay(span.dateTo);
  const [income, expenseMonths] = await Promise.all([
    loadIncomePeriod(storeId, span.dateFrom, span.dateTo, { now, initialPaymentDate: "received", includeSupplierRefunds: false }),
    Promise.all(monthsInRange(span).map(async month => {
      const { actualCash } = await loadRecognizedExpenses(storeId, month, now, true, undefined, { includeActualCash: true });
      return [month, actualCash] as const;
    })),
  ]);
  const receipts = buildIncomeCalculation(income).daily;
  const expensesByMonth = new Map(expenseMonths);
  const points: FinancialWeekPoint[] = [];
  const weeklyData = [];
  const limitationCodes = new Set<Limitation>();
  let hasData = false;

  for (const week of weeks) {
    const { report, suppliers } = await loadWeekReport(storeId, week);
    const chart = projectChart(report);
    const limitations: Limitation[] = [];
    if (chart.profitIncomplete) limitations.push("profit");
    const expenseIncomplete = report.summary.expenseRecognitionIncomplete === true || report.summary.incompleteExpenseCount > 0;
    if (expenseIncomplete) limitations.push("netProfit");
    const hasProfitActivity = chart.hasData || report.summary.expenseEntryCount > 0;
    const profitability = {
      ...chart,
      netProfit: hasProfitActivity && !chart.profitIncomplete && !expenseIncomplete ? report.summary.estimatedNetProfit : null,
    };

    const cashMonths = monthsInRange(week).map(month => expensesByMonth.get(month));
    const cashOutIncomplete = cashMonths.some(month => !month || month.incomplete || month.unconfirmedDates.some(date => inRange(date, week)));
    if (cashOutIncomplete) limitations.push("cashOut");
    const supplierRefunds = sumDays(cashMonths.flatMap(month => month?.refunds ?? []), week);
    const cashIn = round(sumDays(receipts, week) + supplierRefunds);
    const cashOut = cashOutIncomplete ? null : sumDays(cashMonths.flatMap(month => month?.daily ?? []), week);
    const netCash = calculateNetCashFlow(cashIn, cashOut);

    const { receivables, outstandingDp } = report.details;
    const completeReceivables = receivables?.incompleteCount === 0;
    const completeDp = outstandingDp?.incompleteCount === 0;
    if (!completeReceivables) limitations.push("receivables");
    if (!completeDp) limitations.push("outstandingDp");
    const payables = suppliers.supplierDebtIncomplete ? null : suppliers.supplierDebtBalance;
    if (payables === null) limitations.push("payables");
    const balances = {
      receivables: completeReceivables ? receivables.closing : null,
      receivablesOriginated: completeReceivables ? receivables.originated : null,
      receivablesPaid: completeReceivables ? receivables.paid : null,
      outstandingDp: completeDp ? outstandingDp.closing : null,
      payables,
    };
    points.push({ ...week, grossProfit: chart.grossProfit, netCash, receivables: balances.receivables, payables });
    weeklyData.push({ ...week, profitability, cashFlow: { cashIn, cashOut, netCash, supplierRefunds }, balances, limitations });
    for (const limitation of limitations) limitationCodes.add(limitation);
    hasData ||= hasProfitActivity || cashIn !== 0 || cashOut !== 0 || payables !== 0
      || hasBalanceActivity(receivables) || hasBalanceActivity(outstandingDp);
  }

  const previous = weeklyData.at(-2);
  const current = weeklyData.at(-1);
  return {
    hasData,
    points,
    data: {
      unit: "IDR",
      weeks: weeklyData,
      change: previous && current ? {
        revenue: compare(current.profitability.revenue, previous.profitability.revenue),
        costOfGoods: compare(current.profitability.costOfGoods, previous.profitability.costOfGoods),
        grossProfit: compare(current.profitability.grossProfit, previous.profitability.grossProfit),
        netProfit: compare(current.profitability.netProfit, previous.profitability.netProfit),
        grossMarginPercentagePoints: difference(current.profitability.grossMarginPercent, previous.profitability.grossMarginPercent),
        cashIn: compare(current.cashFlow.cashIn, previous.cashFlow.cashIn),
        cashOut: compare(current.cashFlow.cashOut, previous.cashFlow.cashOut),
        netCash: compare(current.cashFlow.netCash, previous.cashFlow.netCash),
        receivables: compare(current.balances.receivables, previous.balances.receivables),
        outstandingDp: compare(current.balances.outstandingDp, previous.balances.outstandingDp),
        payables: compare(current.balances.payables, previous.balances.payables),
      } : null,
      limitationNotes: Object.fromEntries([...limitationCodes].map(code => [code, LIMITATION_NOTES[code]])),
    },
  };
}
