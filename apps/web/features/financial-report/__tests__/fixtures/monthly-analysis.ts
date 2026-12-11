import type { MonthlyReview } from "@/features/financial-analysis/monthly-contracts";
import type { MonthlyFinancialReport } from "../../helpers/monthly-report-types";

export function monthlyAnalysisReview(): MonthlyReview {
  return {
    id: "analysis-example", revisionId: "revision-latest", version: 2,
    dateFrom: "2026-09-01", dateTo: "2026-09-29", generatedAt: "2026-09-29T17:30:00.000Z",
    closedThrough: "2026-09-29",
    comparison: {
      current: { dateFrom: "2026-09-01", dateTo: "2026-09-29" },
      previous: { dateFrom: "2026-08-01", dateTo: "2026-08-29" },
    },
    metrics: {
      customerCount: { label: "Pelanggan bertransaksi", value: 8, unit: "count" },
      repeatCustomerRate: { label: "Pelanggan kembali", value: 25, unit: "percent" },
      customerChange: { label: "Perubahan pelanggan", value: 0, unit: "percent" },
      salesAssignedRate: { label: "Nota dengan Sales", value: 75, unit: "percent" },
      topSalesShare: { label: "Kontribusi Sales teratas", value: 50, unit: "percent" },
      topSalesRevenue: { label: "Omzet Sales teratas", value: 1250000.25, unit: "IDR" },
      revenue: { label: "Omzet", value: 2500000.5, unit: "IDR" },
      revenueChange: { label: "Perubahan omzet", value: -12.5, unit: "percent" },
      transactionCount: { label: "Jumlah nota", value: 12, unit: "count" },
      manualIncome: { label: "Pemasukan manual", value: 0, unit: "IDR" },
      topCategoryRevenue: { label: "Omzet kategori teratas", value: 1000000, unit: "IDR" },
      expenses: { label: "Pengeluaran", value: 3000000.5, unit: "IDR" },
      cashIn: { label: "Kas masuk", value: 2000000, unit: "IDR" },
      cashOut: { label: "Kas keluar", value: 2750000.25, unit: "IDR" },
      netCash: { label: "Kas bersih", value: -750000.25, unit: "IDR" },
      receivables: { label: "Piutang pelanggan", value: 0, unit: "IDR" },
      payables: { label: "Utang pemasok", value: 400000, unit: "IDR" },
    },
    points: [{ dateFrom: "2026-09-23", dateTo: "2026-09-29", grossProfit: null, netCash: -750000.25, receivables: 0, payables: 400000 }],
    findings: {
      conclusion: { status: "attention", text: "Kas bersih {{netCash}} perlu diperhatikan." },
      areas: {
        customers: { status: "stable", points: ["Pelanggan tercatat {{customerCount}}.", "Pelanggan kembali {{repeatCustomerRate}}."] },
        salesTeam: { status: "stable", points: ["Nota dengan Sales {{salesAssignedRate}}.", "Kontribusi Sales teratas {{topSalesShare}}."] },
        sales: { status: "attention", points: ["Omzet {{revenue}}.", "Perubahan omzet {{revenueChange}}."] },
        expenses: { status: "limited", points: ["Pengeluaran {{expenses}}.", "Rincian kategori belum tersedia."] },
        cashFlow: { status: "attention", points: ["Kas masuk {{cashIn}}.", "Kas bersih {{netCash}}."] },
        balances: { status: "stable", points: ["Piutang {{receivables}}.", "Utang {{payables}}."] },
      },
      advice: [{ action: "Periksa pengeluaran tercatat", metric: "netCash", purpose: "Jaga dana untuk kebutuhan operasional.", icon: "wallet", priority: "high" }],
    },
  };
}

export function monthlyAnalysisReport(): MonthlyFinancialReport {
  return {
    year: 2026, month: 9, from: "2026-09-01", to: "2026-09-30", basis: "keuangan",
    income: [], expenses: [], receivables: [], inventoryBalance: 0,
    supplierDebtBalance: 0, warnings: [],
  };
}
