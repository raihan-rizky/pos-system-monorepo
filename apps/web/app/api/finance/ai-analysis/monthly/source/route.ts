import { NextResponse } from "next/server";
import { z } from "zod";
import { MONTHLY_METRICS } from "@/features/financial-analysis/monthly-contracts";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { findMonthlySource } from "@/features/financial-analysis/services/monthly-storage";
import { apiError } from "@/lib/api/responses";
import { handleAuthError } from "@/lib/rbac/guard";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const sourceRequest = z.strictObject({
  id: z.uuid(), revisionId: z.uuid().optional(), generatedAt: z.iso.datetime(), metric: z.enum(MONTHLY_METRICS),
  group: z.coerce.number().int().nonnegative().max(5000),
  offset: z.coerce.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});

export async function GET(request: Request) {
  try {
    const { storeId } = await requireAnalysisAccess(request, "weekly");
    const params = new URL(request.url).searchParams;
    const parsed = sourceRequest.safeParse({
      id: params.get("id"), ...(params.has("revisionId") && { revisionId: params.get("revisionId") }), generatedAt: params.get("generatedAt"), metric: params.get("metric"),
      group: params.get("group") ?? 0, offset: params.get("offset") ?? 0,
    });
    if (!parsed.success) return apiError("Sumber angka yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const source = await findMonthlySource(storeId, parsed.data);
    if (!source) return apiError("Arsip sumber angka belum tersedia.", 404, { code: "NotFound" });
    return NextResponse.json(source, { headers });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Rincian angka belum bisa dibuka.", 503, { code: "ServiceUnavailable" });
  }
}
