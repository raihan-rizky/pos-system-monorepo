import { NextResponse } from "next/server";
import { parseFinancialDateRange } from "@/features/financial-analysis/date-range";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { generateSelectedChartReview } from "@/features/financial-analysis/services/analysis-service";
import { findChartReview } from "@/features/financial-analysis/services/storage";
import { apiError } from "@/lib/api/responses";
import { getLogger } from "@/lib/logger";
import { handleAuthError } from "@/lib/rbac/guard";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const log = getLogger("api:finance:ai-analysis:chart");

function chartRange(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.getAll("dateFrom").length !== 1 || params.getAll("dateTo").length !== 1) return null;
  return parseFinancialDateRange(params.get("dateFrom"), params.get("dateTo"));
}

export async function GET(request: Request) {
  try {
    const { storeId, canGenerate } = await requireAnalysisAccess(request, "chart");
    const range = chartRange(request);
    if (!range) return apiError("Pilih periode grafik yang valid.", 422, { code: "ValidationError" });
    const analysis = await findChartReview(storeId, range);
    return NextResponse.json({ analysis, canGenerate }, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Analisis tersimpan belum bisa dibuka.", 503, { code: "ServiceUnavailable" });
  }
}

export async function POST(request: Request) {
  const rateLimited = enforceRateLimit(request, { namespace: "api:finance:chart-analysis", limit: 6, windowMs: 60_000 });
  if (rateLimited) return rateLimited;

  try {
    const { storeId, canGenerate } = await requireAnalysisAccess(request, "chart");
    if (!canGenerate) return apiError("Izin untuk membuat analisis belum tersedia.", 403, { code: "Forbidden" });
    const range = chartRange(request);
    if (!range) return apiError("Pilih periode grafik yang valid.", 422, { code: "ValidationError" });
    const result = await generateSelectedChartReview(storeId, range, request.signal);
    if (result.status === "empty") {
      return apiError("Belum ada data keuangan untuk periode ini.", 422, { code: "ValidationError" });
    }
    if (result.status === "skipped") {
      return apiError("Analisis untuk periode ini sedang dibuat. Coba lagi sebentar.", 409, { code: "Conflict" });
    }
    return NextResponse.json({ analysis: result.analysis, canGenerate }, { headers });
  } catch (error) {
    const auth = handleAuthError(error);
    if (auth) return auth;
    log.warn("finance.analysis.chart.failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return apiError("Analisis belum selesai. Coba lagi sebentar.", 503, { code: "ServiceUnavailable" });
  }
}
