import type { Prisma } from "@pos/db";
import type { TransactionActivitySource } from "../types";
import { activityExpiresAt, wibDay } from "./retention";

export type TransactionActivityInput = {
  storeId: string;
  transactionId: string;
  invoiceNumber?: string | null;
  source: TransactionActivitySource;
  kind: string;
  label: string;
  actor?: { id?: string | null; name?: string | null } | null;
  eventKey?: string | null;
  summary?: string | null;
  previousValue?: string | null;
  nextValue?: string | null;
};

type ActivityWriter = {
  transactionActivity: {
    createMany(args: Prisma.TransactionActivityCreateManyArgs): Promise<unknown>;
  };
};

export async function recordTransactionActivity(tx: ActivityWriter, input: TransactionActivityInput): Promise<void> {
  await recordTransactionActivities(tx, [input]);
}

export async function recordTransactionActivities(tx: ActivityWriter, inputs: readonly TransactionActivityInput[]): Promise<void> {
  if (!inputs.length) return;
  const occurredAt = new Date();
  const expiresAt = activityExpiresAt(occurredAt);
  const activityDay = wibDay(occurredAt);
  const batchSize = 1_000;
  for (let start = 0; start < inputs.length; start += batchSize) {
    const data = inputs.slice(start, start + batchSize).map((input) => ({
      storeId: input.storeId,
      transactionId: input.transactionId,
      invoiceNumber: input.invoiceNumber ?? null,
      source: input.source,
      kind: input.kind,
      label: input.label,
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.name?.trim() || "Sistem",
      eventKey: input.eventKey ?? null,
      summary: input.summary ?? null,
      previousValue: input.previousValue ?? null,
      nextValue: input.nextValue ?? null,
      occurredAt,
      expiresAt,
      activityDay,
    }));
    await tx.transactionActivity.createMany({ skipDuplicates: true, data });
  }
}
