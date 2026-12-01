import type { Action } from "@/lib/rbac/permissions";
import {
  FINANCIAL_ANALYSIS_RESOURCE,
  FINANCIAL_AREAS,
  type ChartFinancialReview,
  type FinancialArea,
  type FinancialDateRange,
  type WeeklyFinancialReview,
} from "./contracts";

const ANALYSIS_API = "/api/finance/ai-analysis";
const FINANCIAL_REPORT = "/financial-report";
const WEEKLY_SOURCE_ACCESS = ["transaction", "customer.receivable", "income", "expense", "expense.payable"];

type FinancialAccess = {
  canAccess: (path: string) => boolean;
  canPerform: (resource: string, action: Action) => boolean;
};

export type ChartReviewResponse = { analysis: ChartFinancialReview | null; canGenerate: boolean };
export type WeeklyReviewResponse = { review: WeeklyFinancialReview | null; unread: boolean };

export type FinancialAnalysisLocation =
  | { kind: "weekly"; area?: FinancialArea; scope?: "7d" }
  | { kind: "monthly" }
  | { kind: "chart"; range: FinancialDateRange };

export function canReadFinancialChart({ canAccess, canPerform }: FinancialAccess) {
  return canAccess(FINANCIAL_REPORT) && canPerform("financial-report", "read") &&
    canPerform(FINANCIAL_ANALYSIS_RESOURCE, "read");
}

export function canReadWeeklyReview(access: FinancialAccess) {
  return canReadFinancialChart(access) && WEEKLY_SOURCE_ACCESS.every((resource) => access.canPerform(resource, "read"));
}

export function weeklyReviewHref(area?: FinancialArea, scope?: "7d") {
  return `${FINANCIAL_REPORT}?analysis=weekly${area ? `&area=${area}` : ""}${scope ? "&scope=7d" : ""}`;
}

export function chartReviewHref(range: FinancialDateRange) {
  const params = new URLSearchParams({ analysis: "chart", dateFrom: range.dateFrom, dateTo: range.dateTo });
  return `${FINANCIAL_REPORT}?${params}`;
}

export function isFinancialDateRange({ dateFrom, dateTo }: FinancialDateRange) {
  return [dateFrom, dateTo].every((date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const time = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(time.valueOf()) && time.toISOString().slice(0, 10) === date;
  }) && dateFrom <= dateTo;
}

export function financialAnalysisLocation(params: Pick<URLSearchParams, "get">): FinancialAnalysisLocation | null {
  if (params.get("analysis") === "monthly") return { kind: "monthly" };
  if (params.get("analysis") === "weekly") {
    const area = FINANCIAL_AREAS.find((item) => item === params.get("area"));
    return params.get("scope") === "7d" ? { kind: "weekly", area, scope: "7d" } : { kind: "weekly", area };
  }
  if (params.get("analysis") === "chart") {
    const range = { dateFrom: params.get("dateFrom") ?? "", dateTo: params.get("dateTo") ?? "" };
    if (isFinancialDateRange(range)) return { kind: "chart", range };
  }
  return null;
}

export class FinancialAnalysisRequestError extends Error {
  constructor(readonly status: number) {
    super(`Financial analysis request failed (${status})`);
  }
}

export function isFinancialAnalysisDenied(error: unknown) {
  return error instanceof FinancialAnalysisRequestError && (error.status === 401 || error.status === 403);
}

async function requestAnalysis<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${ANALYSIS_API}/${path}`, { cache: "no-store", ...init });
  if (!response.ok) throw new FinancialAnalysisRequestError(response.status);
  return response.json() as Promise<T>;
}

export function fetchFinancialChartReview(range: FinancialDateRange, options?: {
  method?: "GET" | "POST";
  view?: "sales";
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams({ dateFrom: range.dateFrom, dateTo: range.dateTo });
  if (options?.view) params.set("view", options.view);
  return requestAnalysis<ChartReviewResponse>(`chart?${params}`, {
    method: options?.method ?? "GET",
    signal: options?.signal,
  });
}

export async function fetchSavedChartShortcut(range: FinancialDateRange, signal?: AbortSignal) {
  const { analysis } = await fetchFinancialChartReview(range, { signal });
  return analysis?.dateFrom === range.dateFrom && analysis.dateTo === range.dateTo ? analysis : null;
}

function weeklyRequestPath(view?: "sales", scope?: "7d") {
  const params = new URLSearchParams();
  if (view) params.set("view", view);
  if (scope) params.set("scope", scope);
  return params.size ? `weekly?${params}` : "weekly";
}

export function fetchWeeklyReview(signal?: AbortSignal, view?: "sales", scope?: "7d") {
  return requestAnalysis<WeeklyReviewResponse>(weeklyRequestPath(view, scope), { method: "GET", signal });
}

export function markWeeklyReviewRead(id: string, view?: "sales", scope?: "7d") {
  return requestAnalysis<{ unread: false }>(weeklyRequestPath(view, scope), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
}
