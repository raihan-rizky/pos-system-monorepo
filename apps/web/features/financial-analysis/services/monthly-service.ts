import { db } from "@pos/db";
import { getLogger } from "@/lib/logger";
import { getMonthlyAnalysisRanges, type MonthlyReview, type MonthlySnapshot } from "../monthly-contracts";
import { generateMonthlyFindings } from "./generate";
import { loadMonthlyEvidence } from "./monthly-evidence";
import { findMonthlyReview } from "./monthly-storage";
import { claimFinancialAnalysis, findLatestWeeklyReview, releaseFinancialAnalysis, saveFinancialAnalysis, type AnalysisScope } from "./storage";

const log = getLogger("finance:monthly-analysis");

export async function generateMonthlyReview(storeId: string, {
  now = new Date(), automatic = false, signal,
}: { now?: Date; automatic?: boolean; signal?: AbortSignal } = {}): Promise<
  { status: "saved"; review: MonthlyReview } | { status: "empty" | "skipped" }
> {
  const ranges = getMonthlyAnalysisRanges(now);
  const scope: AnalysisScope = { storeId, kind: "monthly", dateFrom: ranges.current.dateFrom, dateTo: ranges.monthEnd };
  signal?.throwIfAborted();
  const token = await claimFinancialAnalysis(scope, true);
  if (!token) return { status: "skipped" };

  try {
    const previous = await findMonthlyReview(storeId, scope.dateFrom, true);
    if (automatic && previous?.dateTo === ranges.current.dateTo) return { status: "skipped" };
    const evidence = await loadMonthlyEvidence(storeId, ranges, now);
    if (Object.keys(evidence.metrics).length === 0) return { status: "empty" };
    const prior = previous ? {
      dateFrom: previous.dateFrom, dateTo: previous.dateTo, findings: previous.findings, metrics: previous.metrics,
    } : await findLatestWeeklyReview(storeId, ranges.current.dateTo).then(weekly => weekly && {
      dateFrom: weekly.dateFrom, dateTo: weekly.dateTo, conclusion: weekly.conclusion,
    });
    signal?.throwIfAborted();
    const findings = await generateMonthlyFindings({
      asOf: evidence.dateTo, metrics: evidence.metrics, partialProfit: evidence.partialProfit,
      comparison: ranges.comparison, trend: evidence.points, previous: prior,
    }, signal);
    if (evidence.partialProfit) findings.areas.profitability.status = "limited";
    const snapshot: MonthlySnapshot = { ...evidence, findings };
    signal?.throwIfAborted();
    const saved = await saveFinancialAnalysis(scope, token, snapshot);
    if (!saved) return { status: "skipped" };
    return { status: "saved", review: {
      id: saved.id, dateFrom: scope.dateFrom, generatedAt: saved.generatedAt, dateTo: snapshot.dateTo,
      metrics: snapshot.metrics, findings: snapshot.findings, points: snapshot.points, partialProfit: snapshot.partialProfit,
    } };
  } finally {
    await releaseFinancialAnalysis(scope, token).catch(() => log.warn("finance.monthly.claim_release_failed"));
  }
}

export async function runMonthlyFinancialAnalysis(now = new Date()) {
  const stores = await db.user.findMany({
    where: { isActive: true, storeId: { not: null } }, distinct: ["storeId"], select: { storeId: true },
  });
  const total = { saved: 0, skipped: 0, failed: 0 };
  for (const { storeId } of stores) {
    if (!storeId) continue;
    try {
      const result = await generateMonthlyReview(storeId, { now, automatic: true });
      if (result.status === "saved") total.saved++;
      else total.skipped++;
    } catch (error) {
      total.failed++;
      log.warn("finance.monthly.job.failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return total;
}
