import { NextResponse } from "next/server";
import { db } from "@pos/db";
import { handleAuthError, requirePermission } from "@/lib/rbac/guard";
import { getLogger } from "@/lib/logger";
import { recordTransactionActivity } from "@/features/transaction-activity/server/record";
import { transactionStatusLabel } from "@/features/transaction-activity/server/payments";

const log = getLogger("api:transactions:cancel-draft");

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requirePermission("transaction.draft", "delete");
    const storeId = user.storeId || "store-main";
    const { id } = await params;

    const cancelled = await db.$transaction(async (tx) => {
      const result = await tx.transaction.updateMany({
        where: { id, storeId, status: "DRAFT" },
        data: { status: "VOIDED" },
      });
      if (result.count !== 1) return false;

      const draft = await tx.transaction.findFirstOrThrow({
        where: { id, storeId },
        select: { invoiceNumber: true, draftNumber: true },
      });
      await recordTransactionActivity(tx, {
        storeId, transactionId: id, invoiceNumber: draft.draftNumber ?? draft.invoiceNumber,
        source: "transaction", kind: "draft.cancelled", label: "Faktur sementara dibatalkan",
        previousValue: transactionStatusLabel("DRAFT"), nextValue: transactionStatusLabel("VOIDED"),
        actor: { id: user.id, name: user.name || user.username },
      });
      return true;
    });

    if (!cancelled) {
      return NextResponse.json(
        { message: "Hanya draft yang bisa dibatalkan" },
        { status: 409 },
      );
    }

    return NextResponse.json({ id, status: "VOIDED" }, { status: 200 });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;
    log.error("Failed to cancel draft:", error);
    return NextResponse.json(
      { message: "Failed to cancel draft" },
      { status: 500 },
    );
  }
}
