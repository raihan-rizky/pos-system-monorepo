export const FINANCIAL_ANALYSIS_RESOURCE = "chart-ai-insight";
export const FINANCIAL_ANALYSIS_MODEL = "cx/gpt-6-luna(max)";

export const FINANCIAL_ANALYSIS_STATUSES = ["improving", "stable", "mixed", "attention", "limited"] as const;
export type FinancialAnalysisStatus = (typeof FINANCIAL_ANALYSIS_STATUSES)[number];

export const FINANCIAL_AREAS = ["profitability", "cashFlow", "balances"] as const;
export type FinancialArea = (typeof FINANCIAL_AREAS)[number];

export type FinancialAnalysisFinding = {
  status: FinancialAnalysisStatus;
  bullets: string[];
};

export type FinancialDateRange = { dateFrom: string; dateTo: string };
export type FinancialComparison = { current: FinancialDateRange; previous: FinancialDateRange };

export type FinancialWeekPoint = FinancialDateRange & {
  grossProfit: number | null;
  netCash: number | null;
  receivables: number | null;
  payables: number | null;
};

export type ChartFinancialReview = FinancialDateRange & FinancialAnalysisFinding & {
  id: string;
  generatedAt: string;
};

export type WeeklyFinancialFindings = {
  conclusion: FinancialAnalysisFinding;
  areas: Record<FinancialArea, FinancialAnalysisFinding>;
};

export type WeeklyFinancialReview = FinancialDateRange & WeeklyFinancialFindings & {
  id: string;
  generatedAt: string;
  weeks: FinancialWeekPoint[];
  comparison?: FinancialDateRange;
};
