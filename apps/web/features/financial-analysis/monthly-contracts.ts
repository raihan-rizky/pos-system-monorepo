import { buildFinancialReportRange } from "@/features/financial-report/helpers/report-core";
import type { FinancialAnalysisStatus, FinancialComparison, FinancialDateRange, FinancialWeekPoint } from "./contracts";
import { getLastCompletedFinancialDay } from "./date-range";

export const MONTHLY_AREAS = ["profitability", "sales", "expenses", "cashFlow", "balances"] as const;
export type LegacyMonthlyArea = (typeof MONTHLY_AREAS)[number];
export const CURRENT_MONTHLY_AREAS = ["customers", "salesTeam", "sales", "expenses", "cashFlow", "balances"] as const;
export type CurrentMonthlyArea = (typeof CURRENT_MONTHLY_AREAS)[number];
export type MonthlyArea = LegacyMonthlyArea | CurrentMonthlyArea;

export const MONTHLY_METRICS = [
  "customerCount", "repeatCustomerRate", "customerChange", "salesAssignedRate", "topSalesShare", "topSalesRevenue", "topCategoryRevenue",
  "grossProfit", "missingCostSales", "revenue", "revenueChange", "transactionCount", "manualIncome",
  "salesCategoryChange", "expenses", "largestExpense", "largestExpenseShare", "expenseCategoryChange", "cashIn", "cashOut", "netCash", "receivables", "payables",
] as const;
export type MonthlyMetricKey = (typeof MONTHLY_METRICS)[number];
export const MONTHLY_AREA_METRICS = {
  profitability: ["grossProfit", "missingCostSales"],
  sales: ["revenue", "revenueChange", "transactionCount", "manualIncome", "salesCategoryChange"],
  expenses: ["expenses", "largestExpense", "largestExpenseShare", "expenseCategoryChange"],
  cashFlow: ["netCash", "cashIn", "cashOut"],
  balances: ["receivables", "payables"],
} as const satisfies Record<LegacyMonthlyArea, readonly MonthlyMetricKey[]>;
export const CURRENT_MONTHLY_AREA_METRICS = {
  customers: ["customerCount", "repeatCustomerRate", "customerChange"],
  salesTeam: ["topSalesShare", "salesAssignedRate", "topSalesRevenue"],
  sales: [...MONTHLY_AREA_METRICS.sales, "topCategoryRevenue"],
  expenses: MONTHLY_AREA_METRICS.expenses,
  cashFlow: MONTHLY_AREA_METRICS.cashFlow,
  balances: MONTHLY_AREA_METRICS.balances,
} as const satisfies Record<CurrentMonthlyArea, readonly MonthlyMetricKey[]>;

export const MONTHLY_ADVICE_ICONS = ["wallet", "calendar", "receipt", "users", "sales", "trend"] as const;
export const MONTHLY_ADVICE_PRIORITIES = ["high", "medium", "low"] as const;
export type MonthlyAdvice = {
  action: string;
  metric: MonthlyMetricKey;
  purpose: string;
  icon: (typeof MONTHLY_ADVICE_ICONS)[number];
  priority: (typeof MONTHLY_ADVICE_PRIORITIES)[number];
};
export type MonthlyUnit = "IDR" | "percent" | "count";

export type MonthlyMetric = { label: string; value: number; unit: MonthlyUnit };
export type MonthlyMetrics = Partial<Record<MonthlyMetricKey, MonthlyMetric>>;
export type FindingSegment = { text: string } | { metric: MonthlyMetricKey };
export type MonthlyFinding = { status: FinancialAnalysisStatus; text: string };
export type MonthlyAreaFinding = { status: FinancialAnalysisStatus; points: [string, string] };
export type MonthlyFindings = {
  conclusion: MonthlyFinding;
  areas: Record<LegacyMonthlyArea, MonthlyAreaFinding>;
  advice: string[];
};

export type CurrentMonthlyFindings = {
  conclusion: MonthlyFinding;
  areas: Record<CurrentMonthlyArea, { status: FinancialAnalysisStatus; points: string[] }>;
  advice: MonthlyAdvice[];
};
export const MONTHLY_SOURCE_KINDS = ["ATK", "SPANDUK", "PERCETAKAN", "PLAT", "STEMPEL", "PRINT", "UNKNOWN", "MANUAL", "MANUAL_TRANSFER", "MANUAL_INCOME", "MANUAL_RECEIVABLE"] as const;
export type MonthlySourceKind = (typeof MONTHLY_SOURCE_KINDS)[number];

export type MonthlySourceRow = {
  kind?: MonthlySourceKind;
  id: string;
  label: string;
  date: string;
  value: number | null;
  invoiceId?: string;
  lines?: Array<{ label: string; revenue: number; cost: number | null }>;
};
export type MonthlySourceGroup = {
  label: string;
  range?: FinancialDateRange;
  moneyTone?: "positive" | "negative";
  rows: MonthlySourceRow[];
};
export type MonthlySource = {
  breakdown: Array<{ label: string; value: number; unit?: MonthlyUnit }>;
  notes: string[];
  groups: MonthlySourceGroup[];
};
export type MonthlySources = Partial<Record<MonthlyMetricKey, MonthlySource>>;

export type MonthlyReviewData = {
  dateTo: string;
  metrics: MonthlyMetrics;
  points: FinancialWeekPoint[];
} & ({ version?: 1; findings: MonthlyFindings; partialProfit: boolean; summaryStatus?: undefined }
  | ({ version: 2; comparison?: FinancialComparison | null; closedThrough?: string } & (
    { findings: CurrentMonthlyFindings; summaryStatus?: undefined }
    | { findings: null; summaryStatus: "retrying" | "unavailable" }
  )));
export type MonthlyReview = MonthlyReviewData & { id: string; dateFrom: string; generatedAt: string; revisionId?: string };
export type MonthlySourceFingerprints = Partial<Record<MonthlyMetricKey, string>>;
export type MonthlySourceChanges = {
  dateTo: string;
  checkedAt: string;
  changes: Partial<Record<MonthlyMetricKey, { current: MonthlyMetric | null }>>;
};
export type MonthlySnapshot = MonthlyReviewData & {
  sources: MonthlySources;
  sourceFingerprints?: MonthlySourceFingerprints;
  receiptSnapshots?: import("./monthly-receipt").MonthlyReceipts;
  summaryRetry?: { dueAt: string; limitedAreas: CurrentMonthlyArea[] };
};
export type MonthlyHistoryPage = {
  review: MonthlyReview | null;
  newer: string | null;
  older: string | null;
};
export type MonthlyReviewResponse = MonthlyHistoryPage & {
  unread: boolean;
  canGenerate: boolean;
};
export type MonthlySourceResponse = {
  metric: MonthlyMetric;
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  breakdown: MonthlySource["breakdown"];
  notes: string[];
  groups: Array<Omit<MonthlySourceGroup, "rows"> & { count: number }>;
  page: { group: number; rows: MonthlySourceRow[]; next: number | null } | null;
};

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const monthDay = (year: number, monthIndex: number, day: number) => new Date(Date.UTC(year, monthIndex, day));

export function getMonthlyAnalysisRanges(now: Date, closedThrough = getLastCompletedFinancialDay(now)) {
  const current = buildFinancialReportRange("month", now);
  const [year, month] = current.dateFrom.split("-").map(Number);
  const monthEnd = isoDay(monthDay(year, month, 0));
  const closedDay = buildFinancialReportRange("today", closedThrough).dateTo;
  if (closedDay < current.dateFrom) return { current, monthEnd, comparison: null };
  const comparableEnd = closedDay < current.dateTo ? closedDay : current.dateTo;
  const comparedDays = Math.min(Number(comparableEnd.slice(8)), monthDay(year, month - 1, 0).getUTCDate());
  const comparison: FinancialComparison = {
    current: { dateFrom: current.dateFrom, dateTo: isoDay(monthDay(year, month - 1, comparedDays)) },
    previous: {
      dateFrom: isoDay(monthDay(year, month - 2, 1)),
      dateTo: isoDay(monthDay(year, month - 2, comparedDays)),
    },
  };
  return { current, monthEnd, comparison };
}

const writtenNumber = /\b(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas(?:an)?|puluh(?:an)?|(?:se)?ratus(?:an)?|seribu|ribu(?:an)?|sejuta|juta(?:an)?|semiliar|miliar(?:an)?|setriliun|triliun(?:an)?|separuh|setengah|persen|perseratus|kali\s+lipat)\b/iu;

export function parseGroundedFinding(text: string, references: readonly string[]): FindingSegment[] {
  const allowed = new Set(references);
  const result: FindingSegment[] = [];
  for (const part of text.split(/(\{\{[A-Za-z]+\}\})/u).filter(Boolean)) {
    const reference = /^\{\{([A-Za-z]+)\}\}$/u.exec(part)?.[1];
    if (reference && allowed.has(reference) && MONTHLY_METRICS.includes(reference as MonthlyMetricKey)) {
      result.push({ metric: reference as MonthlyMetricKey });
      continue;
    }
    if (/[{}%\p{N}]/u.test(part) || writtenNumber.test(part)) {
      throw new Error("Temuan memuat angka tanpa referensi.");
    }
    result.push({ text: part });
  }
  return result;
}

export function monthlyMetricTone(metric: MonthlyMetricKey, value: number): "positive" | "negative" | undefined {
  if (value === 0) return undefined;
  if (value < 0 || ["expenses", "largestExpense", "cashOut"].includes(metric)) return "negative";
  if (["revenue", "manualIncome", "topSalesRevenue", "topCategoryRevenue", "cashIn", "netCash", "revenueChange",
    "customerChange", "salesCategoryChange", "expenseCategoryChange"].includes(metric)) return "positive";
  return undefined;
}
