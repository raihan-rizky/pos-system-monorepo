import { NextResponse } from "next/server";
import { handleAuthError } from "@/lib/rbac/guard";
import { getLogger } from "@/lib/logger";
import {
  canContinueActivityStream,
  requireTransactionActivityViewer,
} from "@/features/transaction-activity/server/access";
import { activityNotifier } from "@/features/transaction-activity/server/listener";
import { createActivityStream } from "@/features/transaction-activity/server/live-stream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const log = getLogger("api:transaction-activity-stream");

export async function GET(request: Request) {
  try {
    const viewer = await requireTransactionActivityViewer();
    const stream = createActivityStream({
      signal: request.signal,
      canRead: () => canContinueActivityStream(viewer),
      subscribe: (subscriber) => activityNotifier.subscribe(viewer.storeId, subscriber),
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    const auth = handleAuthError(error);
    if (auth) return auth;
    log.error("transaction-activity.stream.failed", { error });
    return NextResponse.json({ message: "Pembaruan langsung belum tersedia." }, { status: 503 });
  }
}
