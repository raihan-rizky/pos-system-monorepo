import { randomUUID } from "node:crypto";
import { db } from "@pos/db";
import type { CurrentMonthlyArea, CurrentMonthlyFindings, MonthlyHistoryPage, MonthlyMetricKey, MonthlyReview, MonthlySnapshot, MonthlySourceFingerprints, MonthlySourceResponse } from "../monthly-contracts";
import type { FinancialComparison } from "../contracts";
import type { AnalysisScope } from "./storage";
import type { MonthlyReceipt } from "../monthly-receipt";
import { FINANCIAL_ANALYSIS_MODEL } from "../contracts";
import { monthlyReviewSchema, monthlySourceSchema } from "./monthly-result";

type SavedRow = { revisionId?: string; id: string; dateFrom: string; generatedAt: Date; result: unknown };
const SOURCE_PAGE_SIZE = 25;
const SUMMARY_RETRY_EXPIRY_MS = 2 * 60_000;

export async function findMonthlyReview(storeId: string, month: string, includePrevious = false): Promise<MonthlyReview | null> {
  const [row] = await db.$queryRaw<SavedRow[]>`
    SELECT a."id", a."dateFrom", a."generatedAt", r."id" AS "revisionId",
           a."result" - 'sources' - 'sourceFingerprints' - 'receiptSnapshots' - 'summaryRetry' AS "result"
    FROM "pos_financial_ai_analyses" a
    LEFT JOIN "pos_financial_ai_analysis_revisions" r
      ON r."analysisId" = a."id" AND r."generatedAt" = a."generatedAt"
    WHERE a."storeId" = ${storeId} AND a."kind" = 'monthly' AND a."generatedAt" IS NOT NULL
      AND ("dateFrom" = ${month} OR (${includePrevious} AND "dateFrom" < ${month}))
    ORDER BY a."dateFrom" DESC, a."generatedAt" DESC
    LIMIT 1
  `;
  if (!row) return null;
  const result = monthlyReviewSchema.safeParse(row.result);
  return result.success ? {
    ...result.data, revisionId: row.revisionId ?? undefined, id: row.id, dateFrom: row.dateFrom, generatedAt: row.generatedAt.toISOString(),
  } : null;
}

export async function findMonthlyHistoryPage(storeId: string, revision?: string): Promise<MonthlyHistoryPage> {
  const [row] = await db.$queryRaw<Array<SavedRow & { newer: string | null; older: string | null; claimedAt: string | null }>>`
    WITH snapshots AS (
      SELECT a."id", a."dateFrom", r."id" AS "revisionId", r."generatedAt"
      FROM "pos_financial_ai_analyses" a
      JOIN "pos_financial_ai_analysis_revisions" r ON r."analysisId" = a."id"
      WHERE a."storeId" = ${storeId} AND a."kind" = 'monthly'
      UNION ALL
      SELECT a."id", a."dateFrom", NULL, a."generatedAt"
      FROM "pos_financial_ai_analyses" a
      WHERE a."storeId" = ${storeId} AND a."kind" = 'monthly' AND a."generatedAt" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "pos_financial_ai_analysis_revisions" r
          WHERE r."analysisId" = a."id" AND r."generatedAt" = a."generatedAt"
        )
    ), pages AS (
      SELECT *,
        LAG(COALESCE("revisionId", "id")) OVER newest AS newer,
        LEAD(COALESCE("revisionId", "id")) OVER newest AS older
      FROM snapshots
      WINDOW newest AS (ORDER BY "generatedAt" DESC, "id" DESC)
    )
    SELECT p.*, COALESCE(r."result", a."result") - 'sources' - 'sourceFingerprints' - 'receiptSnapshots' - 'summaryRetry' AS "result",
      CASE WHEN a."generatedAt" = p."generatedAt" THEN a."result" #>> '{summaryRetry,claimedAt}' END AS "claimedAt"
    FROM pages p
    JOIN "pos_financial_ai_analyses" a ON a."id" = p."id"
    LEFT JOIN "pos_financial_ai_analysis_revisions" r ON r."id" = p."revisionId"
    WHERE CASE WHEN ${revision ?? null}::text IS NULL THEN p.newer IS NULL
      ELSE COALESCE(p."revisionId", p."id") = ${revision ?? null} END
  `;
  if (!row) return { review: null, newer: null, older: null };
  const parsed = monthlyReviewSchema.safeParse(row.result);
  const { newer, older } = row;
  if (!parsed.success) return { review: null, newer, older };
  const review: MonthlyReview = {
    ...parsed.data, revisionId: row.revisionId ?? undefined, id: row.id, dateFrom: row.dateFrom, generatedAt: row.generatedAt.toISOString(),
  };
  const expired = row.claimedAt && Date.now() >= Date.parse(row.claimedAt) + SUMMARY_RETRY_EXPIRY_MS;
  if (review.summaryStatus === "retrying" && (newer || expired)) review.summaryStatus = "unavailable";
  return { review, newer, older };
}

type SummaryRetry = Pick<MonthlySnapshot, "dateTo" | "metrics" | "points"> & {
  id: string; revisionId: string; storeId: string; generatedAt: Date;
  limitedAreas: CurrentMonthlyArea[]; comparison?: FinancialComparison | null;
};

export async function claimMonthlySummaryRetry() {
  const now = new Date().toISOString();
  const [retry] = await db.$queryRaw<SummaryRetry[]>`
    WITH candidate AS (
      SELECT a."id", r."id" AS "revisionId"
      FROM "pos_financial_ai_analyses" a
      JOIN "pos_financial_ai_analysis_revisions" r
        ON r."analysisId" = a."id" AND r."generatedAt" = a."generatedAt"
      WHERE a."kind" = 'monthly' AND a."result" ->> 'summaryStatus' = 'retrying'
        AND a."result" #>> '{summaryRetry,claimedAt}' IS NULL
        AND (a."result" #>> '{summaryRetry,dueAt}')::timestamp <= ${now}::timestamp
        AND NOT EXISTS (
          SELECT 1 FROM "pos_financial_ai_analyses" n
          WHERE n."storeId" = a."storeId" AND n."kind" = 'monthly'
            AND (n."generatedAt", n."id") > (a."generatedAt", a."id")
        )
      ORDER BY (a."result" #>> '{summaryRetry,dueAt}')::timestamp
      LIMIT 1 FOR UPDATE OF a SKIP LOCKED
    )
    UPDATE "pos_financial_ai_analyses" a
    SET "result" = jsonb_set(a."result", '{summaryRetry,claimedAt}', to_jsonb(${now}::text))
    FROM candidate
    WHERE a."id" = candidate."id"
    RETURNING a."id", a."storeId", a."generatedAt", candidate."revisionId",
      a."result" ->> 'dateTo' AS "dateTo", a."result" -> 'metrics' AS "metrics",
      a."result" -> 'points' AS "points", a."result" -> 'comparison' AS "comparison",
      a."result" #> '{summaryRetry,limitedAreas}' AS "limitedAreas"
  `;
  return retry ?? null;
}

export async function finishMonthlySummaryRetry(
  { id, storeId, revisionId, generatedAt }: SummaryRetry,
  summary: { findings: CurrentMonthlyFindings } | { findings: null; summaryStatus: "unavailable" },
) {
  const patch = JSON.stringify(summary);
  const timestamp = generatedAt.toISOString();
  const count = await db.$executeRaw`
    WITH updated AS (
      UPDATE "pos_financial_ai_analyses" a
      SET "result" = (a."result" - 'summaryRetry' - 'summaryStatus') || ${patch}::jsonb
      FROM "pos_financial_ai_analysis_revisions" r
      WHERE a."id" = ${id} AND a."storeId" = ${storeId} AND a."kind" = 'monthly'
        AND a."generatedAt" = ${timestamp}::timestamp
        AND r."id" = ${revisionId} AND r."analysisId" = a."id" AND r."generatedAt" = a."generatedAt"
        AND a."result" #>> '{summaryRetry,claimedAt}' IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "pos_financial_ai_analyses" n
          WHERE n."storeId" = a."storeId" AND n."kind" = 'monthly'
            AND (n."generatedAt", n."id") > (a."generatedAt", a."id")
        )
      RETURNING a."id"
    )
    UPDATE "pos_financial_ai_analysis_revisions" r
    SET "result" = (r."result" - 'summaryRetry' - 'summaryStatus') || ${patch}::jsonb
    FROM updated
    WHERE r."id" = ${revisionId} AND r."analysisId" = updated."id"
  `;
  return count === 1;
}

export async function isMonthlyReviewUnread(review: MonthlyReview, userId: string) {
  const read = await db.financialAiAnalysisRead.findUnique({
    where: { analysisId_userId: { analysisId: review.id, userId } }, select: { readAt: true },
  });
  return !read || read.readAt < new Date(review.generatedAt);
}

export async function markMonthlyReviewRead(review: MonthlyReview, userId: string) {
  await db.$executeRaw`
    INSERT INTO "pos_financial_ai_analysis_reads" AS r ("analysisId", "userId", "readAt")
    VALUES (${review.id}, ${userId}, ${review.generatedAt}::timestamp)
    ON CONFLICT ("analysisId", "userId") DO UPDATE SET "readAt" = GREATEST(r."readAt", EXCLUDED."readAt")
  `;
}

export async function findMonthlySource(storeId: string, options: {
  id: string; generatedAt: string; revisionId?: string; metric: MonthlyMetricKey; group: number; offset: number;
}): Promise<MonthlySourceResponse | null> {
  const { id, generatedAt, revisionId, metric: key, group, offset } = options;
  const [row] = await db.$queryRaw<Array<{
    dateFrom: string; dateTo: string; generatedAt: Date; metric: unknown; source: unknown;
  }>>`
    SELECT a."dateFrom", r."result" ->> 'dateTo' AS "dateTo", r."generatedAt",
      r."result" -> 'metrics' -> ${key}::text AS "metric",
      r."result" -> 'sources' -> ${key}::text AS "source"
    FROM "pos_financial_ai_analysis_revisions" r
    JOIN "pos_financial_ai_analyses" a ON a."id" = r."analysisId"
    WHERE a."id" = ${id} AND a."storeId" = ${storeId} AND a."kind" = 'monthly'
      AND r."generatedAt" = ${generatedAt}::timestamp
      AND (${revisionId ?? null}::text IS NULL OR r."id" = ${revisionId ?? null})
    LIMIT 1
  `;
  if (!row || row.generatedAt.toISOString() !== generatedAt) return null;
  const parsed = monthlySourceSchema.safeParse(row.source);
  const value = row.metric as MonthlySourceResponse["metric"] | null;
  if (!parsed.success || !value || typeof value.value !== "number") return null;
  const { breakdown, notes, groups } = parsed.data;
  const selected = groups[group];
  const rows = selected?.rows.slice(offset, offset + SOURCE_PAGE_SIZE);
  return {
    metric: value, dateFrom: row.dateFrom, dateTo: row.dateTo, generatedAt,
    breakdown, notes,
    groups: groups.map(({ rows: entries, ...metadata }) => ({ ...metadata, count: entries.length })),
    page: rows ? { group, rows, next: offset + rows.length < selected.rows.length ? offset + rows.length : null } : null,
  };
}


type RevisionRef = { id: string; revisionId?: string; generatedAt: string };

export async function saveMonthlySnapshot(scope: AnalysisScope, token: string, result: MonthlySnapshot) {
  const revisionId = randomUUID();
  const { receiptSnapshots: _private, ...latest } = result;
  // Prisma stores UTC wall time in a PostgreSQL timestamp without time zone.
  const generatedAt = new Date().toISOString();
  const [row] = await db.$queryRaw<Array<{ id: string; generatedAt: Date }>>`
    WITH updated AS (
      UPDATE "pos_financial_ai_analyses"
      SET "result" = ${JSON.stringify(latest)}::jsonb, "model" = ${FINANCIAL_ANALYSIS_MODEL},
          "generatedAt" = GREATEST(${generatedAt}::timestamp, "generatedAt" + interval '1 millisecond'),
          "claimToken" = NULL, "claimUntil" = NULL
      WHERE "storeId" = ${scope.storeId} AND "kind" = 'monthly'
        AND "dateFrom" = ${scope.dateFrom} AND "dateTo" = ${scope.dateTo} AND "claimToken" = ${token}
      RETURNING "id", "generatedAt"
    ), preserved AS (
      INSERT INTO "pos_financial_ai_analysis_revisions" ("id", "analysisId", "generatedAt", "result")
      SELECT ${revisionId}, "id", "generatedAt", ${JSON.stringify(result)}::jsonb FROM updated
      RETURNING "analysisId", "generatedAt"
    )
    SELECT "analysisId" AS "id", "generatedAt" FROM preserved
  `;
  return row && { id: row.id, revisionId, generatedAt: row.generatedAt.toISOString() };
}

export async function findMonthlyFingerprint(storeId: string, { id, revisionId, generatedAt }: RevisionRef) {
  const [row] = await db.$queryRaw<Array<{
    dateFrom: string; dateTo: string; fingerprints: MonthlySourceFingerprints | null;
    comparison: FinancialComparison | null; hasComparison: boolean;
  }>>`
    SELECT a."dateFrom", r."result" ->> 'dateTo' AS "dateTo", r."result" -> 'sourceFingerprints' AS "fingerprints",
           r."result" -> 'comparison' AS "comparison", r."result" ? 'comparison' AS "hasComparison"
    FROM "pos_financial_ai_analysis_revisions" r JOIN "pos_financial_ai_analyses" a ON a."id" = r."analysisId"
    WHERE a."id" = ${id} AND a."storeId" = ${storeId} AND a."kind" = 'monthly'
      AND r."generatedAt" = ${generatedAt}::timestamp
      AND (${revisionId ?? null}::text IS NULL OR r."id" = ${revisionId ?? null})
  `;
  return row ?? null;
}

export async function findArchivedReceipt(storeId: string, { id, revisionId, generatedAt, invoiceId }: RevisionRef & { invoiceId: string }) {
  const [row] = await db.$queryRaw<Array<{ receipt: MonthlyReceipt | null }>>`
    SELECT r."result" -> 'receiptSnapshots' -> ${invoiceId}::text AS "receipt"
    FROM "pos_financial_ai_analysis_revisions" r JOIN "pos_financial_ai_analyses" a ON a."id" = r."analysisId"
    WHERE a."id" = ${id} AND a."storeId" = ${storeId} AND a."kind" = 'monthly'
      AND r."generatedAt" = ${generatedAt}::timestamp
      AND (${revisionId ?? null}::text IS NULL OR r."id" = ${revisionId ?? null})
      AND EXISTS (
        SELECT 1 FROM jsonb_each(r."result" -> 'sources') s
        CROSS JOIN LATERAL jsonb_array_elements(s.value -> 'groups') g
        CROSS JOIN LATERAL jsonb_array_elements(g.value -> 'rows') item
        WHERE item.value ->> 'invoiceId' = ${invoiceId}
      )
  `;
  return row ?? null;
}
