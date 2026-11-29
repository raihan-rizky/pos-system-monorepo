import type { Prisma } from "@pos/db";

type Numeric = number | { toString(): string };

/** Net cash retained by the drawer, including the cash part of split tenders. */
export function cashReceived(transaction: {
  paymentMethod?: string;
  status: string;
  total: Numeric;
  amountPaid: Numeric;
  change?: Numeric;
  payments?: { method: string; amount: Numeric }[];
}) {
  if (transaction.payments?.length) {
    const cash = transaction.payments.reduce((sum, payment) =>
      sum + (payment.method === "CASH" ? Number(payment.amount) : 0), 0);
    return Math.max(0, cash - Number(transaction.change ?? 0));
  }
  // Older transactions have no payment rows; their primary method is the only evidence.
  if (transaction.paymentMethod && transaction.paymentMethod !== "CASH") return 0;
  return Number(transaction.status === "DP" ? transaction.amountPaid : transaction.total);
}

export async function getShiftCashSummary(
  client: Pick<Prisma.TransactionClient, "transaction">,
  shift: { id: string; storeId: string; openedAt: Date; openingBalance: Numeric },
  asOf: Date,
) {
  const transactions = await client.transaction.findMany({
    where: {
      storeId: shift.storeId,
      status: { in: ["COMPLETED", "DP"] },
      createdAt: { gte: shift.openedAt, lte: asOf },
    },
    select: {
      total: true,
      amountPaid: true,
      status: true,
      paymentMethod: true,
      change: true,
      payments: { select: { method: true, amount: true } },
    },
  });
  const totalCashTransactions = transactions.reduce(
    (total, transaction) => total + cashReceived(transaction),
    0,
  );
  const openingBalance = Number(shift.openingBalance);

  return {
    shiftId: shift.id,
    openingBalance,
    totalCashTransactions,
    expectedBalance: openingBalance + totalCashTransactions,
  };
}
