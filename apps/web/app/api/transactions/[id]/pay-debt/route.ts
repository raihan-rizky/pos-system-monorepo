import { NextResponse } from "next/server";
import { db, Prisma } from "@pos/db";
import { z } from "zod";
import { AuthError, canAuthenticatedUserAccessPage, requirePermission, handleAuthError } from "@/lib/rbac/guard";
import { isActiveDebt } from "@/features/customer-debt/helpers/payment-terms";

import { getLogger } from "@/lib/logger";
import { recordReceivablePaymentActivity } from "@/features/transaction-activity/server/payments";
import { captureReceiptSnapshot, recordReceiptChange, shouldRecordReceiptChange } from "@/features/receipt-changes/server/receipt-change-audit";

const log = getLogger("api:transactions:id:pay-debt");
export const dynamic = "force-dynamic";

// Thrown inside the payment transaction when a concurrent request already
// settled this transaction (re-read no longer DP, or a guarded write matched
// no row). Surfaced as a 409 so the client can refresh and retry.
class DebtConflictError extends Error {
  constructor() {
    super("DEBT_CONFLICT");
    this.name = "DebtConflictError";
  }
}

const payDebtSchema = z.object({
  amount: z.number().positive("Jumlah harus lebih dari 0"),
  paymentMethod: z.enum(["CASH", "DEBIT", "CREDIT", "QRIS", "TRANSFER"]).default("CASH"),
  customerId: z.string().optional(),
  note: z.string().max(300).optional(),
  payments: z.array(z.object({
    method: z.enum(["CASH", "DEBIT", "CREDIT", "QRIS", "TRANSFER"]),
    amount: z.number().min(0),
  })).optional(),
});

// POST /api/transactions/[id]/pay-debt
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requirePermission("customer.receivable", "read");
    await requirePermission("customer.receivable.payment", "create");
    if (!await canAuthenticatedUserAccessPage(user, "/customers")) throw new AuthError(403, "Akses halaman Pelanggan diperlukan.");
    const storeId = user.storeId || "store-main";
    const { id } = await params;
    const body = await request.json();
    const parsed = payDebtSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { message: "Validation error", errors: parsed.error.flatten() },
        { status: 422 }
      );
    }

    const { amount, customerId, note, paymentMethod, payments: rawPayments } = parsed.data;

    // Resolve payments array
    const resolvedPayments = rawPayments && rawPayments.length > 0
      ? rawPayments
      : [{ method: paymentMethod, amount }];

    const totalPaymentAmount = resolvedPayments.reduce((sum, p) => sum + p.amount, 0);

    if (!Number.isFinite(totalPaymentAmount) || totalPaymentAmount <= 0) {
      return NextResponse.json(
        { message: "Jumlah pembayaran harus lebih dari 0" },
        { status: 422 },
      );
    }

    // Determine primary payment method for note
    const primaryPaymentMethod = resolvedPayments.reduce((primary, p) =>
      p.amount > primary.amount ? p : primary,
      resolvedPayments[0],
    ).method;

    // Fetch transaction
    const transaction = await db.transaction.findFirst({
      where: { id, storeId },
      select: {
        id: true,
        status: true,
        paymentMethod: true,
        total: true,
        amountPaid: true,
        customerId: true,
        note: true,
      },
    });

    if (!transaction) {
      return NextResponse.json(
        { message: "Transaksi tidak ditemukan" },
        { status: 404 }
      );
    }

    const currentPaid = Number(transaction.amountPaid);
    const total = Number(transaction.total);
    if (!isActiveDebt({
      status: transaction.status,
      paymentMethod: transaction.paymentMethod,
      total,
      amountPaid: currentPaid,
    })) {
      return NextResponse.json(
        { message: "Transaksi ini tidak memiliki piutang aktif" },
        { status: 422 }
      );
    }

    const maxAmount = total - currentPaid;

    if (totalPaymentAmount > maxAmount) {
      return NextResponse.json(
        {
          message: `Jumlah pembayaran (${totalPaymentAmount}) melebihi sisa piutang (${maxAmount})`,
          maxAmount,
        },
        { status: 422 }
      );
    }

    const debtCustomerId = transaction.customerId ?? customerId ?? null;

    if (debtCustomerId) {
      const debtCustomer = await db.customer.findFirst({
        where: { id: debtCustomerId, storeId },
        select: { id: true },
      });

      if (!debtCustomer) {
        return NextResponse.json(
          { message: "Customer tidak ditemukan untuk pembayaran piutang" },
          { status: 404 }
        );
      }
    }

    // Process payment in a transaction.
    //
    // The status/maxAmount checks above run before the transaction opens and
    // are therefore advisory only: two concurrent payments can both pass them
    // and then both apply, double-charging the customer and driving
    // customer.totalDebt negative. Inside the transaction we re-read the
    // authoritative row, re-validate, and use optimistically-guarded writes
    // (`updateMany` constrained to the still-DP row and to a sufficient
    // totalDebt). A zero match means a concurrent request beat us, so we abort
    // with 409 and record nothing.
    const updated = await db.$transaction(async (tx: Prisma.TransactionClient) => {
      // Match the customer → invoice lock order used by checkout and void.
      if (debtCustomerId) {
        await tx.$queryRawUnsafe(
          'SELECT "id" FROM "pos_customers" WHERE "id" = $1 AND "storeId" = $2 FOR UPDATE',
          debtCustomerId, storeId,
        );
      }
      await tx.$queryRawUnsafe(
        'SELECT "id" FROM "pos_transactions" WHERE "id" = $1 AND "storeId" = $2 FOR UPDATE',
        id, storeId,
      );
      const fresh = await tx.transaction.findFirst({
        where: { id, storeId },
        select: {
          id: true,
          invoiceNumber: true,
          draftNumber: true,
          status: true,
          paymentMethod: true,
          total: true,
          amountPaid: true,
          customerId: true,
          note: true,
        },
      });

      if (
        !fresh ||
        fresh.customerId !== transaction.customerId ||
        !isActiveDebt({
          status: fresh.status,
          paymentMethod: fresh.paymentMethod,
          total: Number(fresh.total),
          amountPaid: Number(fresh.amountPaid),
        })
      ) {
        throw new DebtConflictError();
      }

      const receiptBefore = shouldRecordReceiptChange(user, fresh.status)
        ? await captureReceiptSnapshot(tx, storeId, id)
        : null;

      const freshPaid = Number(fresh.amountPaid);
      const freshTotal = Number(fresh.total);
      if (totalPaymentAmount > freshTotal - freshPaid) {
        throw new DebtConflictError();
      }

      const newAmountPaid = freshPaid + totalPaymentAmount;
      const newStatus =
        fresh.status === "DP" && newAmountPaid >= freshTotal
          ? "COMPLETED"
          : fresh.status;

      const guardedTx = await tx.transaction.updateMany({
        where: {
          id,
          storeId,
          status: fresh.status,
          amountPaid: fresh.amountPaid,
          total: fresh.total,
          customerId: fresh.customerId,
          note: fresh.note,
          ...(fresh.status === "COMPLETED" ? { paymentMethod: "TEMPO" } : {}),
        },
        data: {
          amountPaid: newAmountPaid,
          status: newStatus,
          ...(!fresh.customerId && debtCustomerId ? { customerId: debtCustomerId } : {}),
          // Append the manual note if provided, else keep existing note
          note: note
            ? (fresh.note ? `${fresh.note} | ${note}` : note)
            : fresh.note,
        },
      });

      if (guardedTx.count !== 1) {
        throw new DebtConflictError();
      }

      // Update the customer debt ledger. For older/unlinked transactions shown
      // by customer-name matching, attach the selected customer now so the
      // paid-off invoice remains visible in piutang history.
      if (debtCustomerId) {
        const guardedCustomer = await tx.customer.updateMany({
          where: { id: debtCustomerId, storeId, totalDebt: { gte: totalPaymentAmount } },
          data: {
            totalDebt: { decrement: totalPaymentAmount },
            totalSpent: { increment: totalPaymentAmount },
            lastVisitAt: new Date(),
          },
        });

        if (guardedCustomer.count !== 1) {
          throw new DebtConflictError();
        }
      }

      // Umum invoices have no customer ledger, but every payment must remain
      // linked to its invoice for debt history and financial collections.
      await tx.debtPaymentLog.createMany({
        data: resolvedPayments.map((p) => ({
          transactionId: id,
          customerId: debtCustomerId,
          storeId,
          amount: p.amount,
          paymentMethod: p.method,
          note: note || null,
        })),
      });

      await recordReceivablePaymentActivity(tx, {
        storeId, transactionId: id, invoiceNumber: fresh.invoiceNumber ?? fresh.draftNumber,
        actor: { id: user.id, name: user.name || user.username },
        amount: totalPaymentAmount, methods: resolvedPayments.map(payment => payment.method),
        previousBalance: freshTotal - freshPaid, remainingBalance: freshTotal - newAmountPaid,
      });

      if (receiptBefore) {
        await recordReceiptChange(tx, { storeId, transactionId: id, actor: user, before: receiptBefore });
      }

      return {
        id,
        amountPaid: newAmountPaid,
        status: newStatus,
      };
    });

    return NextResponse.json({
      success: true,
      transaction: {
        id: updated.id,
        amountPaid: updated.amountPaid,
        status: updated.status,
      },
    });
  } catch (error) {
    const authErr = handleAuthError(error);
    if (authErr) return authErr;

    if (error instanceof DebtConflictError) {
      return NextResponse.json(
        { message: "Pembayaran piutang sudah diproses oleh permintaan lain" },
        { status: 409 }
      );
    }

    log.error("[POST /api/transactions/[id]/pay-debt]", error);
    return NextResponse.json(
      { message: "Gagal mencatat pembayaran piutang transaksi" },
      { status: 500 }
    );
  }
}
