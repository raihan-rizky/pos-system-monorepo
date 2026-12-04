import { NextResponse } from "next/server";
import { db } from "@pos/db";
import { handleAuthError } from "@/lib/rbac/guard";
import { getLogger } from "@/lib/logger";
import { requireTransactionActivityViewer } from "@/features/transaction-activity/server/access";
import { ActivityQueryError, listTransactionActivities, parseActivityQuery } from "@/features/transaction-activity/server/read";

export const dynamic = "force-dynamic";
const log = getLogger("api:transaction-activity-timeline");

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await requireTransactionActivityViewer();
    const { id } = await params;
    const paramsForTimeline = new URL(request.url).searchParams;
    const query = parseActivityQuery(new URLSearchParams({ cursor: paramsForTimeline.get("cursor") ?? "" }));
    const timeline = await listTransactionActivities(viewer.storeId, query, { transactionId: id });
    if (!query.cursor && timeline.data.length === 0) {
      const invoice = await db.transaction.findFirst({
        where: { id, storeId: viewer.storeId },
        select: { id: true },
      });
      if (!invoice) return NextResponse.json({ message: "Timeline invoice tidak ditemukan." }, { status: 404 });
    }
    return NextResponse.json(timeline, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    const auth = handleAuthError(error);
    if (auth) return auth;
    if (error instanceof ActivityQueryError) return NextResponse.json({ message: error.message }, { status: 400 });
    log.error("transaction-activity.timeline.failed", { error });
    return NextResponse.json({ message: "Timeline invoice belum bisa dimuat. Silakan coba lagi." }, { status: 500 });
  }
}
