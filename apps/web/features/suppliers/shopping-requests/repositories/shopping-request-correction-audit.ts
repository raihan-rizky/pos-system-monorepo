import type { Prisma } from "@pos/db";

export async function nextShoppingCorrectionAuditDate(
  tx: Prisma.TransactionClient,
  { storeId, requestId }: { storeId: string; requestId: string },
): Promise<Date> {
  const [row] = await tx.$queryRaw<Array<{ createdAt: Date }>>`
    SELECT GREATEST(timezone('UTC', clock_timestamp()), MAX("createdAt") + INTERVAL '1 millisecond') AS "createdAt"
    FROM "pos_shopping_request_corrections"
    WHERE "storeId" = ${storeId} AND "shoppingRequestId" = ${requestId}
  `;
  return row.createdAt;
}
