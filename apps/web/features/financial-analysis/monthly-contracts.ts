import type { FinancialAnalysisStatus, FinancialDateRange, FinancialWeekPoint } from "./contracts";

export const MONTHLY_AREAS = ["profitability", "sales", "expenses", "cashFlow", "balances"] as const;
export type MonthlyArea = (typeof MONTHLY_AREAS)[number];

export const MONTHLY_METRICS = [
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
} as const satisfies Record<MonthlyArea, readonly MonthlyMetricKey[]>;
export type MonthlyUnit = "IDR" | "percent" | "count";

export type MonthlyMetric = { label: string; value: number; unit: MonthlyUnit };
export type MonthlyMetrics = Partial<Record<MonthlyMetricKey, MonthlyMetric>>;
export type FindingSegment = { text: string } | { metric: MonthlyMetricKey };
export type MonthlyFinding = { status: FinancialAnalysisStatus; text: string };
export type MonthlyAreaFinding = { status: FinancialAnalysisStatus; points: [string, string] };
export type MonthlyFindings = {
  conclusion: MonthlyFinding;
  areas: Record<MonthlyArea, MonthlyAreaFinding>;
  advice: string[];
};

export type MonthlySourceRow = {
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
  findings: MonthlyFindings;
  points: FinancialWeekPoint[];
  partialProfit: boolean;
};
export type MonthlyReview = MonthlyReviewData & { id: string; dateFrom: string; generatedAt: string };
export type MonthlySnapshot = MonthlyReviewData & { sources: MonthlySources };
export type MonthlyReviewResponse = {
  review: MonthlyReview | null;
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

const localeDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
});
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const monthDay = (year: number, monthIndex: number, day: number) => new Date(Date.UTC(year, monthIndex, day));

export function getMonthlyAnalysisRanges(now: Date) {
  const today = localeDate.format(now);
  const [year, month, day] = today.split("-").map(Number);
  const dateFrom = isoDay(monthDay(year, month - 1, 1));
  const comparedDays = Math.min(day, monthDay(year, month - 1, 0).getUTCDate());
  return {
    current: { dateFrom, dateTo: today },
    monthEnd: isoDay(monthDay(year, month, 0)),
    comparison: {
      current: { dateFrom, dateTo: isoDay(monthDay(year, month - 1, comparedDays)) },
      previous: {
        dateFrom: isoDay(monthDay(year, month - 2, 1)),
        dateTo: isoDay(monthDay(year, month - 2, comparedDays)),
      },
    },
  };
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
