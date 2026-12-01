import { NextResponse } from "next/server";
import { z } from "zod";
import { jakartaToday } from "@/features/financial-report/helpers/daily-income";
import { getCompletedFinancialWeeks, getLastCompletedFinancialDay } from "@/features/financial-analysis/date-range";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { findLatestWeeklyReview, hasReadWeeklyReview, markWeeklyReviewRead } from "@/features/financial-analysis/services/storage";
import { apiError } from "@/lib/api/responses";
import { handleAuthError } from "@/lib/rbac/guard";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const readRequestSchema = z.strictObject({ id: z.uuid() });

function weeklyReview(storeId: string, request: Request) {
  const now = new Date();
  if (new URL(request.url).searchParams.get("scope") === "7d") {
    return findLatestWeeklyReview(storeId, jakartaToday(getLastCompletedFinancialDay(now)), true);
  }
  const weeks = getCompletedFinancialWeeks(now);
  return findLatestWeeklyReview(storeId, weeks[weeks.length - 1].dateTo);
}

export async function GET(request: Request) {
  try {
    const { storeId, userId } = await requireAnalysisAccess(request, "weekly");
    const review = await weeklyReview(storeId, request);
    const unread = review ? !(await hasReadWeeklyReview(review.id, userId)) : false;
    return NextResponse.json({ review, unread }, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Ringkasan mingguan belum bisa dibuka.", 503, { code: "ServiceUnavailable" });
  }
}

export async function PATCH(request: Request) {
  try {
    const { storeId, userId } = await requireAnalysisAccess(request, "weekly");
    const body = readRequestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError("Ringkasan yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const review = await weeklyReview(storeId, request);
    if (review?.id !== body.data.id) {
      return apiError("Ringkasan tersimpan sudah berubah. Muat ulang ringkasannya.", 404, { code: "NotFound" });
    }
    await markWeeklyReviewRead(review.id, userId);
    return NextResponse.json({ unread: false }, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Ringkasan belum dapat ditandai dibaca.", 503, { code: "ServiceUnavailable" });
  }
}
