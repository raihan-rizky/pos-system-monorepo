import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FinancialDateRange } from "../../contracts";
import { loadChartEvidence, loadWeeklyEvidence } from "../evidence";

const source = vi.hoisted(() => ({
  charts: vi.fn(), cashIn: vi.fn(), expenses: vi.fn(), payables: vi.fn(),
}));
vi.mock("@/features/financial-report/services/financial-report", () => ({ loadFinancialReport: source.charts }));
vi.mock("@/features/financial-report/services/daily-income", () => ({ loadIncomePeriod: source.cashIn }));
vi.mock("@/features/financial-report/services/monthly-report", () => ({ getMonthlyFinancialReport: source.payables }));
vi.mock("@/features/keuangan/services/recognized-finance", () => ({ loadRecognizedExpenses: source.expenses }));

const prior = { dateFrom: "2026-10-19", dateTo: "2026-10-25" };
const latest = { dateFrom: "2026-10-26", dateTo: "2026-11-01" };
const weeks = [prior, latest];

function report({ revenue = 0, grossProfit = 0, cost = 0, netProfit = 0, transactionCount = 0,
  missingCost = 0, receivables = 0, incompleteReceivables = 0, dp = 0 } = {}) {
  return {
    summary: { revenue, transactionCount, manualIncomeCount: 0, grossProfit, missingCostLineCount: missingCost,
      lossStokNet: 0, expenseTotal: grossProfit - netProfit, expenseEntryCount: netProfit === grossProfit ? 0 : 1,
      incompleteExpenseCount: 0, estimatedNetProfit: netProfit },
    details: {
      sales: { manual: 0 },
      profit: { salesWithCost: revenue, recordedCost: cost, missingItemDetailsCount: 0, missingStockCostCount: 0 },
      receivables: { opening: 0, originated: receivables, paid: 0, closing: receivables, incompleteCount: incompleteReceivables },
      outstandingDp: { opening: 0, originated: dp, paid: 0, closing: dp, incompleteCount: 0 },
    },
    lossStok: [],
    trend: { granularity: "daily", points: [] },
    salespersons: [{ name: "Private Person" }],
    topProducts: [{ productName: "Secret customer order" }],
  };
}

function expenseMonth({ daily = [], refunds = [], incomplete = false, unconfirmedDates = [] }: {
  daily?: Array<{ date: string; total: number }>;
  refunds?: Array<{ date: string; total: number }>;
  incomplete?: boolean;
  unconfirmedDates?: string[];
} = {}) {
  return {
    actualCash: { daily, refunds, incomplete, unconfirmedDates },
    rows: [{ applicantName: "Private Person", description: "Secret customer order" }],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  source.charts.mockResolvedValue(report());
  source.cashIn.mockResolvedValue({ days: [], contributions: [], outstandingDp: [] });
  source.expenses.mockResolvedValue(expenseMonth());
  source.payables.mockResolvedValue({ supplierDebtBalance: 0, supplierDebtIncomplete: false });
});

describe("evidence for a selected chart period", () => {
  it("compares equal periods and distinguishes a recorded zero from an absent baseline", async () => {
    source.charts.mockImplementation(async (_storeId: string, from: string) => from === latest.dateFrom
      ? report({ revenue: 1000.25, cost: 600, grossProfit: 400.25, transactionCount: 2 })
      : report({ transactionCount: 1 }));

    const result = await loadChartEvidence("store-1", latest);
    expect(result).toMatchObject({
      hasData: true,
      data: {
        current: { ...latest, revenue: 1000.25, costOfGoods: 600, grossProfit: 400.25, grossMarginPercent: 40.01 },
        previous: { ...prior, revenue: 0, grossMarginPercent: null },
        change: { revenue: { amount: 1000.25, percent: null }, grossMarginPercentagePoints: null },
      },
    });
    expect(source.charts.mock.calls).toEqual([
      ["store-1", latest.dateFrom, latest.dateTo, { includeExpenses: false, profitScope: "ATK" }],
      ["store-1", prior.dateFrom, prior.dateTo, { includeExpenses: false, profitScope: "ATK" }],
    ]);
    expect(JSON.stringify(result.data)).not.toMatch(/Private Person|Secret customer order|netProfit|payables|cashIn/);

    source.charts.mockImplementation(async (_storeId: string, from: string) => from === latest.dateFrom
      ? report({ revenue: 1000.25, cost: 600, grossProfit: 400.25, transactionCount: 2 })
      : report());
    await expect(loadChartEvidence("store-1", latest)).resolves.toMatchObject({
      data: { previous: { ...prior, revenue: null }, change: { revenue: null } },
    });
  });

  it("keeps revenue and omits untrustworthy HPP, margin and gross-profit comparisons", async () => {
    source.charts.mockImplementation(async (_storeId: string, from: string) => from === latest.dateFrom
      ? report({ revenue: 120, cost: 30, grossProfit: 60, transactionCount: 1, missingCost: 1 })
      : report({ revenue: 100, cost: 30, grossProfit: 70, transactionCount: 1 }));

    await expect(loadChartEvidence("store-1", latest)).resolves.toMatchObject({
      hasData: true,
      data: {
        current: { revenue: 120, costOfGoods: null, grossProfit: null, grossMarginPercent: null, profitIncomplete: true },
        change: { revenue: { amount: 20, percent: 20 }, grossProfit: null, costOfGoods: null },
      },
    });
  });

  it("includes a loss day when complete daily chart points show both loss and profit", async () => {
    source.charts.mockResolvedValueOnce({
      ...report({ revenue: 210, cost: 70, grossProfit: 40, transactionCount: 3 }),
      trend: { granularity: "daily", points: [
        { bucketKey: "2026-10-26", omzet: 110, cost: 20, labaKotor: -10 },
        { bucketKey: "2026-10-28", omzet: 100, cost: 50, labaKotor: 50 },
      ] },
    });

    await expect(loadChartEvidence("store-1", latest)).resolves.toMatchObject({
      data: { lossDay: { date: "2026-10-26", revenueAllCategories: 110, costOfGoodsATK: 20, grossProfitATK: -10 } },
    });
  });

  it("skips generation when the selected period has no records", async () => {
    source.charts.mockImplementation(async (_storeId: string, from: string) => from === prior.dateFrom
      ? report({ revenue: 100, cost: 30, grossProfit: 70, transactionCount: 1 })
      : report());
    await expect(loadChartEvidence("store-1", latest)).resolves.toMatchObject({ hasData: false });
    expect(source.charts).toHaveBeenCalledTimes(1);
  });
});

describe("weekly evidence", () => {
  it("uses each WIB month’s actual cash once across the week and applies refunds as inflows", async () => {
    source.charts.mockImplementation(async (_storeId: string, from: string) => from === latest.dateFrom
      ? report({ grossProfit: 80.25, netProfit: 15.5, cost: 20, revenue: 100.25, transactionCount: 1, receivables: 1000, dp: 99 })
      : report({ grossProfit: 12, netProfit: 10, cost: 11, revenue: 23, transactionCount: 1, receivables: 310 }));
    source.cashIn.mockResolvedValue({
      days: [{ date: "2026-10-25", total: 20 }, { date: "2026-11-01", total: 151.25 }],
      contributions: [], outstandingDp: [],
    });
    source.expenses.mockImplementation(async (_storeId: string, month: string) => month === "2026-10"
      ? expenseMonth({ daily: [{ date: "2026-10-19", total: 3.75 }, { date: "2026-10-31", total: 29.75 }] })
      : expenseMonth({ daily: [{ date: "2026-11-01", total: 12.5 }, { date: "2026-11-02", total: 999 }],
          refunds: [{ date: "2026-11-01", total: 8.25 }] }));
    source.payables.mockImplementation(async (_storeId: string, _year: number, month: number, cutoff: Date) => ({
      supplierDebtBalance: cutoff.toISOString() === "2026-11-01T16:59:59.999Z" && month === 11 ? 180.25 : 210,
      supplierDebtIncomplete: false,
    }));

    const result = await loadWeeklyEvidence("store-1", weeks);
    expect(result).toMatchObject({
      hasData: true,
      points: [
        { ...prior, grossProfit: 12, netCash: 16.25, receivables: 310, payables: 210 },
        { ...latest, grossProfit: 80.25, netCash: 117.25, receivables: 1000, payables: 180.25 },
      ],
      data: { weeks: [expect.any(Object), {
        ...latest,
        profitability: { netProfit: 15.5 },
        cashFlow: { cashIn: 159.5, cashOut: 42.25, supplierRefunds: 8.25 },
        balances: { outstandingDp: 99 },
      }] },
    });
    expect(source.expenses.mock.calls.map((call) => call[1])).toEqual(["2026-10", "2026-11"]);
    expect(source.cashIn.mock.calls).toEqual([["store-1", prior.dateFrom, latest.dateTo,
      { now: new Date("2026-11-01T16:59:59.999Z"), initialPaymentDate: "received", includeSupplierRefunds: false }]]);
    expect(source.payables.mock.calls.at(-1)).toEqual(["store-1", 2026, 11,
      new Date("2026-11-01T16:59:59.999Z"), { basis: "supplier-closing" }]);
    expect(JSON.stringify(result.data)).not.toMatch(/Private Person|Secret customer order|store-1/);
  });

  it("uses nulls for missing ledgers and suppresses changes for incomplete weeks", async () => {
    source.charts.mockImplementation(async (_storeId: string, from: string) => from === latest.dateFrom
      ? report({ revenue: 100, grossProfit: 60, transactionCount: 1, missingCost: 1, receivables: 1200, incompleteReceivables: 1 })
      : report({ revenue: 10, grossProfit: 6, transactionCount: 1, receivables: 200 }));
    source.payables.mockImplementation(async (_storeId: string, _year: number, month: number) => ({
      supplierDebtBalance: month === 11 ? null : 300, supplierDebtIncomplete: month === 11,
    }));
    source.expenses.mockImplementation(async (_storeId: string, month: string) => expenseMonth({ incomplete: month === "2026-11" }));

    const result = await loadWeeklyEvidence("store-1", weeks);
    expect(result.points.at(-1)).toEqual({
      ...latest, grossProfit: null, netCash: null, receivables: null, payables: null,
    });
    expect(result.data).toMatchObject({
      weeks: [expect.any(Object), { limitations: expect.arrayContaining(["profit", "cashOut", "receivables", "payables"]) }],
      change: { grossProfit: null, netCash: null, receivables: null, payables: null },
    });
  });

  it("does not use automatic due dates as evidence that payables or actual cash settled", async () => {
    source.expenses.mockResolvedValueOnce(expenseMonth({ unconfirmedDates: ["2026-10-27"] }));
    source.payables.mockResolvedValueOnce({ supplierDebtBalance: 200, supplierDebtIncomplete: false })
      .mockResolvedValueOnce({ supplierDebtBalance: null, supplierDebtIncomplete: true });

    const result = await loadWeeklyEvidence("store-1", weeks);
    expect(result.points).toEqual([
      { ...prior, grossProfit: null, netCash: 0, receivables: 0, payables: 200 },
      { ...latest, grossProfit: null, netCash: null, receivables: 0, payables: null },
    ]);
    expect(result.data).toMatchObject({ weeks: [expect.any(Object), {
      limitations: expect.arrayContaining(["cashOut", "payables"]),
    }] });
  });

  it("skips generation for an empty history", async () => {
    await expect(loadWeeklyEvidence("store-1", weeks satisfies FinancialDateRange[])).resolves.toMatchObject({ hasData: false });
  });
});
