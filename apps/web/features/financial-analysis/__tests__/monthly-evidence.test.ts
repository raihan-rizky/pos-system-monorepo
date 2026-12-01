import { expect, it, vi } from "vitest";
import { getMonthlyAnalysisRanges } from "../monthly-contracts";
import type { ReportEvidenceSink } from "@/features/financial-report/helpers/report-evidence";

const mocks = vi.hoisted(() => ({ report: vi.fn(), income: vi.fn(), cash: vi.fn(), suppliers: vi.fn(), invoices: vi.fn() }));
vi.mock("@pos/db", () => ({ db: { transaction: { findMany: mocks.invoices } } }));
vi.mock("@/features/financial-report/services/financial-report", () => ({ loadFinancialReport: mocks.report }));
vi.mock("@/features/financial-report/services/daily-income", () => ({ loadIncomePeriod: mocks.income }));
vi.mock("@/features/financial-report/services/monthly-report", () => ({ getMonthlyFinancialReport: mocks.suppliers }));
vi.mock("@/features/keuangan/services/recognized-finance", () => ({ loadRecognizedExpenses: mocks.cash }));
import { loadMonthlyEvidence } from "../services/monthly-evidence";

it("reconciles customer and sales metrics, equal-day omzet and actual cash without HPP", async () => {
  mocks.report.mockImplementation((_store: string, from: string, _to: string, { onEvidence }: { onEvidence: ReportEvidenceSink }) => {
    const current = from.startsWith("2026-03");
    const date = current ? "2026-03-18" : "2026-02-18";
    const profitLines = [{ label: "Kertas", revenue: 75, cost: 50 }, ...(current ? [{ label: "Pulpen", revenue: 15, cost: null }] : [])];
    onEvidence("invoice", {
      id: current ? "inv-new" : "inv-old", label: current ? "INV-NEW" : "INV-OLD", date, amount: current ? 100 : 80,
      lines: [...profitLines, { label: "Jasa cetak", revenue: current ? 10 : 5, cost: 1 }],
      profitLines, customerId: "customer-a", salespersonId: "sales-a", receiptType: "ATK",
      salesAllocations: [{ category: "ATK", amount: current ? 90 : 75 }, { category: "Percetakan", amount: current ? 10 : 5 }],
    });
    if (!current) onEvidence("expense", { id: "previous-expense", label: "Operasional", date, amount: 2 });
    if (current) {
      onEvidence("manualIncome", { id: "manual", label: "Pemasukan manual", date, amount: 10 });
      onEvidence("stockLoss", { id: "stock", label: "Stok rusak", date, amount: 2 });
      onEvidence("expense", { id: "expense", label: "Operasional", date, amount: 5 });
      onEvidence("invoice", { id: "inv-late", label: "INV-LATE", date: "2026-03-31", amount: 20, customerId: "customer-a", receiptType: "STEMPEL", profitLines: [
        { label: "Amplop", revenue: 20, cost: 10 },
      ] });
    }
    return {
      summary: { revenue: current ? 130 : 80, grossProfit: 35, expenseTotal: current ? 5 : 2, transactionCount: 2, lossStokNet: 2, missingCostLineCount: 1 },
      details: {
        sales: { invoiceNet: 120, manual: 10 },
        profit: { missingItemDetailsCount: 0, missingStockCostCount: 0, salesWithCost: 95, recordedCost: 60, salesWithoutCost: 15 },
        expenseCategories: [{ label: "Operasional", amount: 5 }],
      },
    };
  });
  mocks.income.mockResolvedValue({ contributions: [
    { id: "payment", date: "2026-03-18", source: "transaction", transactionId: "inv-new", amount: 50 },
  ] });
  mocks.invoices.mockResolvedValue([{ id: "inv-new", invoiceNumber: "INV-NEW", transactionCategory: "ATK" }]);
  mocks.cash.mockResolvedValue({ actualCash: {
    sources: [{ id: "bp-1", date: "2026-03-21", label: "Transfer pembelian manual", value: 5, invoiceId: "inv-new" }],
    daily: [{ date: "2026-03-21", total: 5 }], refunds: [], incomplete: false, unconfirmedDates: [],
  } });
  mocks.suppliers.mockResolvedValue({ supplierDebts: [], supplierDebtBalance: 0, supplierDebtIncomplete: false });
  const now = new Date("2026-03-31T05:00:00Z");
  const result = await loadMonthlyEvidence("store", getMonthlyAnalysisRanges(now), now);
  expect(result.metrics).toMatchObject({
    customerCount: { value: 1 }, repeatCustomerRate: { value: 100 }, customerChange: { value: 0 },
    salesAssignedRate: { value: 50 }, topSalesShare: { value: 83.33 }, revenue: { value: 130 },
    revenueChange: { value: 37.5 }, netCash: { value: 45 },
    salesCategoryChange: { label: "Selisih penjualan nota · ATK", value: 15 },
    largestExpenseShare: { value: 100 }, expenseCategoryChange: { value: 3 },
  });
  expect(result.metrics.grossProfit).toBeUndefined();
  expect(result.sources.customerCount?.groups[0].rows[0]).toMatchObject({ invoiceId: "inv-new", value: 100, kind: "ATK" });
  expect(JSON.stringify(result.sources)).not.toMatch(/customer-a|sales-a|profitLines/);
  expect(result.sources.revenueChange?.groups[0]).toMatchObject({
    range: { dateFrom: "2026-03-01", dateTo: "2026-03-28" },
    rows: [expect.objectContaining({ id: "inv-new" }), expect.objectContaining({ id: "manual" })],
  });
  expect(result.sources.netCash?.groups[0].rows[0]).toMatchObject({ invoiceId: "inv-new", kind: "ATK" });
  expect(result.sources.netCash?.groups[1]).toMatchObject({
    moneyTone: "negative", rows: [{ id: "bp-1", date: "2026-03-21", label: "Transfer pembelian manual", value: 5, kind: "MANUAL_TRANSFER" }],
  });
  expect(result.sources.netCash?.groups[1].rows[0]).not.toHaveProperty("invoiceId");
  expect(result.sources.salesCategoryChange?.groups.map(group => group.rows.map(row => row.value))).toEqual([[90], [75]]);
  expect(result.sources.expenseCategoryChange?.groups.map(group => group.rows.map(row => row.value))).toEqual([[5], [2]]);
  expect(result.points.at(-1)).toMatchObject({ grossProfit: null, netCash: 45 });
});

it("keeps a valid comparison when the current period has no sales", async () => {
  mocks.report.mockImplementation((_store: string, from: string, _to: string, { onEvidence }: { onEvidence: ReportEvidenceSink }) => {
    const previous = from.startsWith("2026-02");
    if (previous) onEvidence("invoice", { id: "inv-old", label: "INV-OLD", date: "2026-02-18", amount: 80 });
    return {
      summary: { revenue: previous ? 80 : 0, grossProfit: 0, expenseTotal: 0, transactionCount: 0, lossStokNet: 0, missingCostLineCount: 0 },
      details: { profit: { missingItemDetailsCount: 0, missingStockCostCount: 0, salesWithoutCost: 0 }, sales: { invoiceNet: 0, manual: 0 } },
    };
  });
  mocks.income.mockResolvedValue({ contributions: [] });
  mocks.cash.mockResolvedValue({ actualCash: { sources: [], daily: [], refunds: [], incomplete: false, unconfirmedDates: [] } });
  mocks.suppliers.mockResolvedValue({ supplierDebts: [], supplierDebtBalance: 0, supplierDebtIncomplete: false });
  const now = new Date("2026-03-31T05:00:00Z");
  const result = await loadMonthlyEvidence("store", getMonthlyAnalysisRanges(now), now);
  expect(result.metrics.revenueChange?.value).toBe(-100);
  expect(result.sources.revenueChange?.groups[0].rows).toEqual([]);
  expect(result.sources.revenueChange?.groups[1].rows).toHaveLength(1);
});

it("does not load a prior month to infer a decline on the first morning WIB", async () => {
  mocks.report.mockClear();
  mocks.report.mockImplementation((_store: string, from: string, _to: string, { onEvidence }: { onEvidence: ReportEvidenceSink }) => {
    const previous = from.startsWith("2026-11");
    if (previous) onEvidence("invoice", { id: "prior-invoice", label: "NOTA-LALU", date: "2026-11-01", amount: 80 });
    return {
      summary: { revenue: previous ? 80 : 0, expenseTotal: 0, transactionCount: 0 },
      details: { sales: { invoiceNet: 0, manual: 0 } },
    };
  });
  mocks.income.mockResolvedValue({ contributions: [] });
  mocks.invoices.mockResolvedValue([]);
  mocks.cash.mockResolvedValue({ actualCash: { sources: [], daily: [], refunds: [], incomplete: false, unconfirmedDates: [] } });
  mocks.suppliers.mockResolvedValue({ supplierDebts: [], supplierDebtBalance: 0, supplierDebtIncomplete: false });
  const now = new Date("2026-11-30T17:25:00Z");
  const result = await loadMonthlyEvidence("store", getMonthlyAnalysisRanges(now), now);
  expect(mocks.report.mock.calls.map(([, from, to]) => [from, to])).toEqual([["2026-12-01", "2026-12-01"]]);
  expect(result.metrics.revenueChange).toBeUndefined();
});
