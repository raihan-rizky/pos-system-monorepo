import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, type Prisma } from "@pos/db";
import { FINANCIAL_ANALYSIS_MODEL, type ChartFinancialReview, type FinancialAnalysisFinding, type FinancialDateRange, type FinancialWeekPoint, type WeeklyFinancialFindings, type WeeklyFinancialReview } from "../contracts";
import { chartFindingSchema, weeklyResultSchema } from "./result-schemas";

export type AnalysisScope = FinancialDateRange & { storeId: string; kind: "chart" | "weekly" | "monthly" };
type SavedResult = FinancialAnalysisFinding | (WeeklyFinancialFindings & { weeks: FinancialWeekPoint[] });

const savedChartSchema = chartFindingSchema.extend({ scopeVersion: z.literal("customers") });

const reviewFields = {
  id: true, dateFrom: true, dateTo: true, generatedAt: true, result: true,
} satisfies Prisma.FinancialAiAnalysisSelect;

export async function claimFinancialAnalysis(scope: AnalysisScope, replaceSaved: boolean) {
  const token = randomUUID();
  const id = randomUUID();
  const rows = await db.$executeRaw`
    INSERT INTO "pos_financial_ai_analyses" AS analysis
      ("id", "storeId", "kind", "dateFrom", "dateTo", "claimToken", "claimUntil")
    VALUES (${id}, ${scope.storeId}, ${scope.kind}, ${scope.dateFrom}, ${scope.dateTo}, ${token},
      (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '10 minutes')
    ON CONFLICT ("storeId", "kind", "dateFrom", "dateTo") DO UPDATE
    SET "claimToken" = EXCLUDED."claimToken", "claimUntil" = EXCLUDED."claimUntil"
    WHERE (analysis."claimUntil" IS NULL OR analysis."claimUntil" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
      AND (${replaceSaved} OR analysis."generatedAt" IS NULL)
  `;
  return rows === 1 ? token : null;
}

export async function saveFinancialAnalysis<T extends SavedResult>(scope: AnalysisScope, token: string, result: T) {
  const generatedAt = new Date();
  const [row] = await db.financialAiAnalysis.updateManyAndReturn({
    where: { ...scope, claimToken: token },
    data: { result, model: FINANCIAL_ANALYSIS_MODEL, generatedAt, claimToken: null, claimUntil: null },
    select: { id: true },
  });
  return row && { ...result, id: row.id, dateFrom: scope.dateFrom, dateTo: scope.dateTo, generatedAt: generatedAt.toISOString() };
}

export async function releaseFinancialAnalysis(scope: AnalysisScope, token: string) {
  await db.financialAiAnalysis.updateMany({
    where: { ...scope, claimToken: token },
    data: { claimToken: null, claimUntil: null },
  });
}

export async function findChartReview(storeId: string, range: FinancialDateRange): Promise<ChartFinancialReview | null> {
  const row = await db.financialAiAnalysis.findUnique({
    where: { storeId_kind_dateFrom_dateTo: { storeId, kind: "chart", ...range } },
    select: reviewFields,
  });
  if (!row?.generatedAt) return null;
  const result = savedChartSchema.safeParse(row.result);
  if (!result.success) return null;
  return { ...range, ...result.data, id: row.id, generatedAt: row.generatedAt.toISOString() };
}

export async function findLatestWeeklyReview(storeId: string, latestDateTo: string, sevenDays = false): Promise<WeeklyFinancialReview | null> {
  const [row] = await db.$queryRaw<Array<{
    id: string; dateFrom: string; dateTo: string; generatedAt: Date; result: unknown;
  }>>`
    SELECT "id", "dateFrom", "dateTo", "generatedAt", "result"
    FROM "pos_financial_ai_analyses"
    WHERE "storeId" = ${storeId} AND "kind" = 'weekly'
      AND "dateTo" <= ${latestDateTo} AND "generatedAt" IS NOT NULL
      AND ("result" ? 'comparison') = ${sevenDays}
    ORDER BY "dateTo" DESC, "generatedAt" DESC
    LIMIT 1
  `;
  if (!row?.generatedAt) return null;
  const result = weeklyResultSchema.safeParse(row.result);
  if (!result.success) return null;
  return { ...result.data, id: row.id, dateFrom: row.dateFrom, dateTo: row.dateTo, generatedAt: row.generatedAt.toISOString() };
}

export async function hasReadWeeklyReview(analysisId: string, userId: string) {
  return Boolean(await db.financialAiAnalysisRead.findUnique({
    where: { analysisId_userId: { analysisId, userId } },
    select: { analysisId: true },
  }));
}

export async function markWeeklyReviewRead(analysisId: string, userId: string) {
  await db.financialAiAnalysisRead.createMany({ data: { analysisId, userId }, skipDuplicates: true });
}
