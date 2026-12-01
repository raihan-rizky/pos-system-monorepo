import { db } from "@pos/db";
import { getLogger } from "@/lib/logger";
import { buildFinancialReportRange } from "@/features/financial-report/helpers/report-core";
import { getLastCompletedFinancialDay, getPreviousFinancialRange } from "../date-range";
import type { FinancialAnalysisFinding, FinancialDateRange, FinancialWeekPoint, WeeklyFinancialFindings } from "../contracts";
import { loadChartEvidence, loadWeeklyEvidence } from "./evidence";
import { generateChartFinding, generateWeeklyFindings } from "./generate";
import { claimFinancialAnalysis, releaseFinancialAnalysis, saveFinancialAnalysis, type AnalysisScope } from "./storage";

const log = getLogger("finance:weekly-ai");

async function generateAndSave<T extends FinancialAnalysisFinding | (WeeklyFinancialFindings & { weeks: FinancialWeekPoint[] })>(
  scope: AnalysisScope,
  build: () => Promise<T | null>,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const token = await claimFinancialAnalysis(scope, scope.kind === "chart");
  if (!token) return { status: "skipped" as const };

  try {
    const result = await build();
    if (!result) return { status: "empty" as const };
    signal?.throwIfAborted();
    const analysis = await saveFinancialAnalysis(scope, token, result);
    return analysis ? { status: "saved" as const, analysis } : { status: "skipped" as const };
  } finally {
    await releaseFinancialAnalysis(scope, token).catch(() => {
      log.warn("finance.analysis.claim_release_failed", { kind: scope.kind });
    });
  }
}

export function generateSelectedChartReview(storeId: string, range: FinancialDateRange, signal?: AbortSignal) {
  return generateAndSave({ storeId, kind: "chart", ...range }, async () => {
    const evidence = await loadChartEvidence(storeId, range);
    if (!evidence.hasData) return null;
    signal?.throwIfAborted();
    return { ...await generateChartFinding(evidence.data, signal), scopeVersion: "customers" as const };
  }, signal);
}

export async function runWeeklyFinancialAnalysis(now = new Date()) {
  const current = buildFinancialReportRange("7d", getLastCompletedFinancialDay(now));
  const previous = getPreviousFinancialRange(current);
  if (!previous) throw new Error("Periode pembanding tujuh hari belum valid.");
  const stores = await db.user.findMany({
    where: { isActive: true, storeId: { not: null } },
    distinct: ["storeId"],
    select: { storeId: true },
  });
  const totals = { saved: 0, skipped: 0, failed: 0 };

  for (const { storeId } of stores) {
    if (!storeId) continue;
    try {
      const result = await generateAndSave({ storeId, kind: "weekly", ...current }, async () => {
        const evidence = await loadWeeklyEvidence(storeId, [previous, current]);
        if (!evidence.hasData) return null;
        const review = await generateWeeklyFindings(evidence.data, { current, previous });
        return { ...review, weeks: evidence.points, comparison: previous };
      });
      if (result.status === "saved") totals.saved++;
      else totals.skipped++;
    } catch (error) {
      totals.failed++;
      log.warn("finance.analysis.weekly.failed", { storeId, errorName: error instanceof Error ? error.name : "UnknownError" });
    }
  }

  return totals;
}
