import { NextResponse } from "next/server";
import { handleAuthError } from "@/lib/rbac/guard";
import { getLogger } from "@/lib/logger";
import { requireTransactionActivityViewer } from "@/features/transaction-activity/server/access";
import { ActivityQueryError, listTransactionActivities, parseActivityQuery } from "@/features/transaction-activity/server/read";

export const dynamic = "force-dynamic";
const log = getLogger("api:transaction-activity");

export async function GET(request: Request) {
  try {
    const viewer = await requireTransactionActivityViewer();
    const query = parseActivityQuery(new URL(request.url).searchParams);
    return NextResponse.json(await listTransactionActivities(viewer.storeId, query, { allowReceiptChanges: viewer.role === "OWNER" }), {
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (error) {
    const auth = handleAuthError(error);
    if (auth) return auth;
    if (error instanceof ActivityQueryError) return NextResponse.json({ message: error.message }, { status: 400 });
    log.error("transaction-activity.list.failed", { error });
    return NextResponse.json({ message: "Aktivitas belum bisa dimuat. Silakan coba lagi." }, { status: 500 });
  }
}
