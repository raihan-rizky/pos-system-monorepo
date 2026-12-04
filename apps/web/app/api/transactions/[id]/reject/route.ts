import { NextResponse } from "next/server";
import { db } from "@pos/db";
import { requirePermission, handleAuthError } from "@/lib/rbac/guard";

import { getLogger } from "@/lib/logger";
import { recordTransactionActivity } from "@/features/transaction-activity/server/record";
import { transactionStatusLabel } from "@/features/transaction-activity/server/payments";

const log = getLogger("api:transactions:id:reject");
export const dynamic = "force-dynamic";

// POST /api/transactions/[id]/reject
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requirePermission("transaction.approve", "delete");
    const storeId = user.storeId || "store-main";
    
    const { id } = await params;

    // Fetch the pending transaction
    const transaction = await db.transaction.findFirst({
      where: { id, storeId },
    });

    if (!transaction) {
      return NextResponse.json({ message: "Transaksi tidak ditemukan" }, { status: 404 });
    }

    if (transaction.status !== "PENDING_APPROVAL") {
      return NextResponse.json({ message: "Transaksi sudah diproses. Gunakan Void pada Riwayat sesuai izin akun." }, { status: 409 });
    }

    const updatedTransaction = await db.$transaction(async (tx) => {
      const result = await tx.transaction.updateMany({
        where: { id, storeId, status: "PENDING_APPROVAL" },
        data: { status: "VOIDED", cashierId: user.id },
      });
      if (result.count !== 1) return null;

      const updated = await tx.transaction.findFirstOrThrow({ where: { id, storeId } });
      await recordTransactionActivity(tx, {
        storeId, transactionId: id, invoiceNumber: updated.invoiceNumber ?? updated.draftNumber,
        source: "transaction", kind: "transaction.rejected", label: "Pengajuan transaksi ditolak",
        previousValue: transactionStatusLabel("PENDING_APPROVAL"), nextValue: transactionStatusLabel("VOIDED"),
        actor: { id: user.id, name: user.name || user.username },
      });
      return updated;
    });
    if (!updatedTransaction) return NextResponse.json({ message: "Transaksi sudah berubah. Muat ulang sebelum mencoba lagi." }, { status: 409 });

    return NextResponse.json(updatedTransaction, { status: 200 });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;

    log.error("Failed to reject transaction:", error);
    return NextResponse.json(
      { message: "Failed to reject transaction" },
      { status: 500 }
    );
  }
}
