import { db } from "@pos/db";
import type { MonthlyMetricKey, MonthlyReview, MonthlySourceResponse } from "../monthly-contracts";
import { monthlyReviewSchema, monthlySourceSchema } from "./monthly-result";

type SavedRow = { id: string; dateFrom: string; generatedAt: Date; result: unknown };
const SOURCE_PAGE_SIZE = 25;

export async function findMonthlyReview(storeId: string, month: string, includePrevious = false): Promise<MonthlyReview | null> {
  const [row] = await db.$queryRaw<SavedRow[]>`
    SELECT "id", "dateFrom", "generatedAt", "result" - 'sources' AS "result"
    FROM "pos_financial_ai_analyses"
    WHERE "storeId" = ${storeId} AND "kind" = 'monthly' AND "generatedAt" IS NOT NULL
      AND ("dateFrom" = ${month} OR (${includePrevious} AND "dateFrom" < ${month}))
    ORDER BY "dateFrom" DESC, "generatedAt" DESC
    LIMIT 1
  `;
  if (!row) return null;
  const result = monthlyReviewSchema.safeParse(row.result);
  return result.success ? {
    ...result.data, id: row.id, dateFrom: row.dateFrom, generatedAt: row.generatedAt.toISOString(),
  } : null;
}

export async function isMonthlyReviewUnread(review: MonthlyReview, userId: string) {
  const read = await db.financialAiAnalysisRead.findUnique({
    where: { analysisId_userId: { analysisId: review.id, userId } }, select: { readAt: true },
  });
  return !read || read.readAt < new Date(review.generatedAt);
}

export async function markMonthlyReviewRead(review: MonthlyReview, userId: string) {
  const readAt = new Date(review.generatedAt);
  await db.$executeRaw`
    INSERT INTO "pos_financial_ai_analysis_reads" AS r ("analysisId", "userId", "readAt")
    VALUES (${review.id}, ${userId}, ${readAt})
    ON CONFLICT ("analysisId", "userId") DO UPDATE SET "readAt" = GREATEST(r."readAt", EXCLUDED."readAt")
  `;
}

export async function findMonthlySource(storeId: string, options: {
  id: string; generatedAt: string; metric: MonthlyMetricKey; group: number; offset: number;
}): Promise<MonthlySourceResponse | null> {
  const { id, generatedAt, metric: key, group, offset } = options;
  const [row] = await db.$queryRaw<Array<{
    dateFrom: string; dateTo: string; generatedAt: Date; metric: unknown; source: unknown;
  }>>`
    SELECT "dateFrom", "result" ->> 'dateTo' AS "dateTo", "generatedAt",
      "result" -> 'metrics' -> ${key}::text AS "metric",
      "result" -> 'sources' -> ${key}::text AS "source"
    FROM "pos_financial_ai_analyses"
    WHERE "id" = ${id} AND "storeId" = ${storeId} AND "kind" = 'monthly' AND "generatedAt" IS NOT NULL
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
