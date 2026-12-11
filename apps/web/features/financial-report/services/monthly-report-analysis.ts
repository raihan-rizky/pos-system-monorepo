import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { findMonthlyReview } from "@/features/financial-analysis/services/monthly-storage";
import { AuthError } from "@/lib/rbac/guard";
import { getLogger } from "@/lib/logger";
import type { MonthlyReportAnalysis } from "../helpers/monthly-report-types";

const log = getLogger("finance:monthly-export-analysis");

/** Export only a permitted saved result; never generate or mark it as read. */
export async function loadMonthlyReportAnalysis(
  request: Request, storeId: string, dateFrom: string,
): Promise<MonthlyReportAnalysis> {
  try {
    const access = await requireAnalysisAccess(request, "weekly");
    if (access.storeId !== storeId) return { status: "restricted" };
    const review = await findMonthlyReview(storeId, dateFrom, false);
    return review ? { status: "available", review } : { status: "missing" };
  } catch (error) {
    if (error instanceof AuthError && error.statusCode === 403) return { status: "restricted" };
    log.error("Analisis AI tersimpan belum dapat dimuat untuk ekspor", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { status: "unavailable" };
  }
}
