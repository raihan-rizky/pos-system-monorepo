import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { generateMonthlyReview } from "@/features/financial-analysis/services/monthly-service";
import { findMonthlyHistoryPage, isMonthlyReviewUnread, markMonthlyReviewRead } from "@/features/financial-analysis/services/monthly-storage";
import { apiError } from "@/lib/api/responses";
import { getLogger } from "@/lib/logger";
import { enforceRateLimit } from "@/lib/rate-limit";
import { handleAuthError } from "@/lib/rbac/guard";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const log = getLogger("api:finance:ai-analysis:monthly");
const readRequest = z.strictObject({ id: z.uuid(), generatedAt: z.iso.datetime() });
const historyCursor = z.string().regex(/^[a-z0-9-]{1,64}$/i).nullable();

export async function GET(request: Request) {
  try {
    const { storeId, userId, canGenerate } = await requireAnalysisAccess(request, "weekly");
    const revision = historyCursor.safeParse(new URL(request.url).searchParams.get("revision"));
    if (!revision.success) return apiError("Analisis yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const page = await findMonthlyHistoryPage(storeId, revision.data ?? undefined);
    if (revision.data && !page.review) return apiError("Analisis tersimpan tidak ditemukan.", 404, { code: "NotFound" });
    const unread = !revision.data && page.review ? await isMonthlyReviewUnread(page.review, userId) : false;
    return NextResponse.json({ ...page, unread, canGenerate }, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Analisis tersimpan belum bisa dibuka.", 503, { code: "ServiceUnavailable" });
  }
}

export async function POST(request: Request) {
  try {
    const { storeId, canGenerate } = await requireAnalysisAccess(request, "weekly");
    if (!canGenerate) return apiError("Izin membuat analisis belum tersedia.", 403, { code: "Forbidden" });
    const limited = enforceRateLimit(request, { namespace: "api:finance:monthly-analysis", limit: 6, windowMs: 60_000 });
    if (limited) return limited;

    const result = await generateMonthlyReview(storeId, { signal: request.signal });
    if (result.status === "skipped") {
      return apiError("Analisis sedang dibuat. Coba lagi sebentar.", 409, { code: "Conflict" });
    }
    if (result.status !== "saved") {
      return apiError("Belum ada data keuangan yang cukup untuk bulan ini.", 422, { code: "ValidationError" });
    }
    return NextResponse.json({ review: result.review, unread: true, canGenerate }, { headers });
  } catch (error) {
    const auth = handleAuthError(error);
    if (auth) return auth;
    log.warn("finance.analysis.monthly.failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return apiError("Analisis bulan ini belum selesai. Coba lagi sebentar.", 503, { code: "ServiceUnavailable" });
  }
}

export async function PATCH(request: Request) {
  try {
    const { storeId, userId } = await requireAnalysisAccess(request, "weekly");
    const parsed = readRequest.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError("Analisis yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const { review } = await findMonthlyHistoryPage(storeId);
    if (!review || review.id !== parsed.data.id || review.generatedAt !== parsed.data.generatedAt) {
      return apiError("Analisis sudah berubah. Muat ulang hasilnya.", 409, { code: "Conflict" });
    }
    await markMonthlyReviewRead(review, userId);
    return NextResponse.json({ unread: false }, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Status baca belum bisa disimpan.", 503, { code: "ServiceUnavailable" });
  }
}
