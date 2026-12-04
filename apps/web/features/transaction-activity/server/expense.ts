import type { Prisma } from "@pos/db";
import { recordTransactionActivity, type TransactionActivityInput } from "./record";

const expenseActivityLabels = {
  attached: "Pengeluaran ditautkan ke invoice",
  detached: "Tautan pengeluaran ke invoice dilepas",
  updated: "Pengeluaran tertaut diperbarui",
  removed: "Pengeluaran tertaut dihapus",
  "proof-removed": "Bukti pengeluaran tertaut dihapus",
};

export async function recordLinkedExpenseActivity(
  tx: Prisma.TransactionClient,
  input: { storeId: string; transactionId?: string | null; actor: TransactionActivityInput["actor"]; action: keyof typeof expenseActivityLabels },
) {
  if (!input.transactionId) return;
  const invoice = await tx.transaction.findFirst({
    where: { id: input.transactionId, storeId: input.storeId },
    select: { id: true, invoiceNumber: true, draftNumber: true },
  });
  if (!invoice) return;

  await recordTransactionActivity(tx, {
    storeId: input.storeId, transactionId: invoice.id, invoiceNumber: invoice.invoiceNumber ?? invoice.draftNumber,
    source: "transaction", kind: "transaction.expense-" + input.action, label: expenseActivityLabels[input.action],
    actor: input.actor,
  });
}
