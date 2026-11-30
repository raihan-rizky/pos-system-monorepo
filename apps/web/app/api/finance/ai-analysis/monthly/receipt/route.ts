import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAnalysisAccess } from "@/features/financial-analysis/services/authorization";
import { findArchivedReceipt } from "@/features/financial-analysis/services/monthly-storage";
import { captureMonthlyReceipts } from "@/features/financial-analysis/services/monthly-receipts";
import { apiError } from "@/lib/api/responses";
import { handleAuthError } from "@/lib/rbac/guard";

export const dynamic = "force-dynamic";
const requestSchema = z.object({
  id: z.uuid(), revisionId: z.uuid().optional(), generatedAt: z.iso.datetime(),
  invoiceId: z.string().min(1).max(150), current: z.literal("1").optional(),
});

export async function GET(request: Request) {
  try {
    const { storeId } = await requireAnalysisAccess(request, "weekly");
    const parsed = requestSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiError("Nota yang dipilih tidak valid.", 422, { code: "ValidationError" });
    const found = await findArchivedReceipt(storeId, parsed.data);
    if (!found) return apiError("Nota tidak ditemukan di sumber analisis ini.", 404, { code: "NotFound" });
    const receipt = parsed.data.current
      ? (await captureMonthlyReceipts(storeId, [parsed.data.invoiceId]))[parsed.data.invoiceId] ?? null
      : found.receipt;
    if (parsed.data.current && !receipt) return apiError("Struk terkini belum tersedia.", 404, { code: "NotFound" });
    return NextResponse.json({ receipt, current: Boolean(parsed.data.current) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleAuthError(error) ?? apiError("Struk belum bisa dibuka.", 503, { code: "ServiceUnavailable" });
  }
}
