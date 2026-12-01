import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { getMonthlyAnalysisRanges, MONTHLY_METRICS, type MonthlySourceChanges } from "@/features/financial-analysis/monthly-contracts";
import { loadMonthlyEvidence } from "@/features/financial-analysis/services/monthly-evidence";
import { findMonthlyFingerprint } from "@/features/financial-analysis/services/monthly-storage";
import { fingerprintMonthlySources } from "@/features/financial-analysis/services/monthly-source-fingerprint";
import { apiError } from "@/lib/api/responses";
import { enforceRateLimit } from "@/lib/rate-limit";
import { handleAuthError } from "@/lib/rbac/guard";

export const dynamic = "force-dynamic";
const requestSchema = z.object({ id: z.uuid(), revisionId: z.uuid().optional(), generatedAt: z.iso.datetime() });

export async function GET(request: Request) {
  try {
    const { storeId } = await requireAnalysisAccess(request, "weekly");
    const parsed = requestSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiError("Analisis yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const limited = enforceRateLimit(request, { namespace: "api:finance:monthly-source-changes", limit: 12, windowMs: 60_000 });
    if (limited) return limited;
    const saved = await findMonthlyFingerprint(storeId, parsed.data);
    if (!saved) return apiError("Arsip sumber angka belum tersedia.", 404, { code: "NotFound" });
    const checkedAt = new Date();
    const result: MonthlySourceChanges = { dateTo: saved.dateTo, checkedAt: checkedAt.toISOString(), changes: {} };
    if (saved.fingerprints) {
      const live = getMonthlyAnalysisRanges(checkedAt);
      const isLiveMonth = live.current.dateFrom === saved.dateFrom;
      const now = isLiveMonth ? checkedAt : new Date(`${saved.dateTo}T23:59:59.999+07:00`);
      const ranges = isLiveMonth ? live : getMonthlyAnalysisRanges(now, now);
      const comparison = !isLiveMonth && saved.hasComparison ? saved.comparison : ranges.comparison;
      const evidence = await loadMonthlyEvidence(storeId, { ...ranges, comparison }, now);
      const fingerprints = fingerprintMonthlySources(evidence.metrics, evidence.sources);
      result.dateTo = evidence.dateTo;
      for (const key of MONTHLY_METRICS) {
        if (saved.fingerprints[key] !== fingerprints[key]) {
          result.changes[key] = { current: evidence.metrics[key] ?? null };
        }
      }
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Perubahan sumber belum bisa diperiksa.", 503, { code: "ServiceUnavailable" });
  }
}
