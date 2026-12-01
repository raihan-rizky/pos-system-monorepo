import { db } from "@pos/db";
import { jakartaToday } from "@/features/financial-report/helpers/daily-income";
import { getLogger } from "@/lib/logger";
import { getMonthlyAnalysisRanges, type MonthlyReview, type MonthlySnapshot } from "../monthly-contracts";
import { getLastCompletedFinancialDay } from "../date-range";
import { generateMonthlyFindings } from "./generate";
import { loadMonthlyEvidence } from "./monthly-evidence";
import { findMonthlyReview, saveMonthlySnapshot } from "./monthly-storage";
import { claimFinancialAnalysis, releaseFinancialAnalysis, type AnalysisScope } from "./storage";

import { fingerprintMonthlySources } from "./monthly-source-fingerprint";
import { captureMonthlyReceipts } from "./monthly-receipts";

const log = getLogger("finance:monthly-analysis");

export async function generateMonthlyReview(storeId: string, {
  now = new Date(), automatic = false, signal,
}: { now?: Date; automatic?: boolean; signal?: AbortSignal } = {}): Promise<
  { status: "saved"; review: MonthlyReview } | { status: "empty" | "skipped" }
> {
  const closedAt = getLastCompletedFinancialDay(now);
  const closedThrough = jakartaToday(closedAt);
  const asOf = automatic ? closedAt : now;
  const ranges = getMonthlyAnalysisRanges(asOf, closedAt);
  const scope: AnalysisScope = { storeId, kind: "monthly", dateFrom: ranges.current.dateFrom, dateTo: ranges.monthEnd };
  signal?.throwIfAborted();
  const token = await claimFinancialAnalysis(scope, true);
  if (!token) return { status: "skipped" };

  try {
    if (automatic) {
      const previous = await findMonthlyReview(storeId, scope.dateFrom);
      if (previous?.version === 2 && previous.dateTo >= ranges.current.dateTo
        && previous.closedThrough && previous.closedThrough >= ranges.current.dateTo
        && previous.comparison?.current.dateTo === ranges.comparison?.current.dateTo
        && previous.comparison?.previous.dateTo === ranges.comparison?.previous.dateTo) return { status: "skipped" };
    }
    const evidence = await loadMonthlyEvidence(storeId, ranges, asOf);
    if (Object.keys(evidence.metrics).length === 0) return { status: "empty" };
    const { metrics, sources, points, dateTo, limitedAreas } = evidence;
    const ids = new Set(Object.values(sources).flatMap(source =>
      source.groups.flatMap(group => group.rows.flatMap(row => row.invoiceId ? [row.invoiceId] : []))));
    const receiptSnapshots = await captureMonthlyReceipts(storeId, [...ids]);
    signal?.throwIfAborted();
    const findings = await generateMonthlyFindings({
      asOf: dateTo, metrics, limitedAreas,
      comparison: ranges.comparison, trend: points,
    }, signal);
    const snapshot: MonthlySnapshot = {
      version: 2, metrics, sources, points, dateTo, findings, receiptSnapshots, comparison: ranges.comparison, closedThrough,
      sourceFingerprints: fingerprintMonthlySources(metrics, sources),
    };
    signal?.throwIfAborted();
    const saved = await saveMonthlySnapshot(scope, token, snapshot);
    if (!saved) return { status: "skipped" };
    return { status: "saved", review: {
      id: saved.id, revisionId: saved.revisionId, dateFrom: scope.dateFrom, generatedAt: saved.generatedAt,
      version: 2, dateTo, metrics, findings, points, comparison: ranges.comparison, closedThrough,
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
