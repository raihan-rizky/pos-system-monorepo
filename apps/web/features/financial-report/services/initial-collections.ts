import type { Prisma } from "@pos/db";

/** Fetch receipts by their own event dates, keeping initial tenders and all-time
 * settlements available for refund allocation before filtering event dates. */
export async function findInitialCollections(
  client: Pick<Prisma.TransactionClient, "transaction">,
  storeId: string,
  dateBounds: { gte: Date; lt: Date },
) {
  const rows = await client.transaction.findMany({
    where: {
      storeId, status: { in: ["COMPLETED", "DP"] },
      OR: [
        { payments: { some: { createdAt: dateBounds } } },
        { debtPaymentLogs: { some: { createdAt: dateBounds } } },
        { createdAt: dateBounds, paymentMethod: { not: "TEMPO" } },
      ],
    },
    select: {
      id: true, createdAt: true, invoiceDate: true, status: true, paymentMethod: true, total: true, amountPaid: true, change: true,
      offlineSyncMetadata: true,
      salesName: true, salesperson: { select: { name: true } },
      payments: { select: { method: true, amount: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      debtPaymentLogs: { select: { id: true, amount: true, paymentMethod: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });
  return rows.map(({ offlineSyncMetadata, ...row }) => ({ ...row,
    total: Number(row.total), amountPaid: Number(row.amountPaid), change: Number(row.change),
    payments: row.payments.map((payment) => ({
      ...payment,
      amount: Number(payment.amount),
      createdAt: offlineSyncMetadata ? row.createdAt : payment.createdAt,
    })),
    debtPaymentLogs: row.debtPaymentLogs.map((payment) => ({ ...payment, amount: Number(payment.amount) })),
  }));
}
