import { db, Prisma } from "@pos/db";
import { giroDuePaymentId, planGiroDuePayments } from "./giro-due-plan";
import { permitSystemPayablePayment } from "./payable-system-payment";
import { syncBackdatedPurchaseCorrectionExpenses } from "../../suppliers/backdated-purchases/repositories/backdated-purchase-repository";

type Tx = Prisma.TransactionClient;
const cents = (amount: unknown) => Math.round(Number(amount) * 100);
const calendarDate = (date: Date) => date.toISOString().slice(0, 10);
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);

async function settlePurchase(tx: Tx, storeId: string, purchaseId: string, now: Date) {
  const [purchase] = await tx.$queryRaw<Array<{
    id: string; shoppingRequestId: string | null; createdById: string;
    method: string | null; dueDate: string | null; amount: string;
  }>>`
    SELECT g."id", g."shoppingRequestId", g."createdById", g."paymentMethod"::text AS method,
      g."paymentDueDate"::text AS "dueDate", g."totalAmount"::text AS amount
    FROM "pos_goods_purchases" g
    WHERE g."storeId" = ${storeId} AND g."id" = ${purchaseId} AND g."status" = 'APPROVED'
    FOR UPDATE OF g
  `;
  if (!purchase) return;
  const [payable] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT d."id" FROM "pos_supplier_payables" d
    WHERE d."storeId" = ${storeId} AND d."goodsPurchaseId" = ${purchase.id}
      AND d."giroHistoryVerifiedAt" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "pos_expense_corrections" c
        WHERE c."storeId" = d."storeId" AND c."action" = 'CANCEL'
          AND c."paymentId" IS NULL AND c."before"->>'purchaseId' = d."goodsPurchaseId"
      )
    FOR UPDATE OF d
  `;
  if (!payable) return;

  const rows = await tx.goodsPurchasePayment.findMany({
    where: { goodsPurchaseId: purchase.id },
    select: { id: true, method: true, amount: true, dueDate: true },
  });
  const schedule = rows.flatMap(row => row.method === "GIRO" && row.dueDate
    ? [{ id: row.id, amountCents: cents(row.amount), dueDate: calendarDate(row.dueDate) }] : []);
  if (!rows.length && purchase.method === "GIRO" && purchase.dueDate) {
    schedule.push({ id: "legacy", amountCents: cents(purchase.amount), dueDate: purchase.dueDate });
  }
  if (!schedule.length) return;

  const [balance] = await tx.$queryRaw<Array<{ paid: string; allPaid: string; correctionId: string | null }>>`
    WITH latest AS (
      SELECT c."id", c."afterSnapshot"
      FROM "pos_shopping_request_corrections" c
      WHERE c."storeId" = ${storeId} AND c."shoppingRequestId" = ${purchase.shoppingRequestId}
      ORDER BY c."createdAt" DESC, c."id" DESC LIMIT 1
    )
    SELECT COALESCE(SUM(amount) FILTER (WHERE method = 'GIRO'), 0)::text AS paid,
      COALESCE(SUM(amount), 0)::text AS "allPaid", (SELECT "id" FROM latest) AS "correctionId"
    FROM (
      SELECT a."amount", a."method"::text FROM "pos_shopping_request_correction_allocations" a
      JOIN latest c ON c."id" = a."correctionId"
      UNION ALL
      SELECT p."amount", 'GIRO' FROM "pos_supplier_payable_payments" p
      WHERE p."payableId" = ${payable.id} AND NOT EXISTS (
        SELECT 1 FROM latest c, jsonb_array_elements(COALESCE(c."afterSnapshot" #> '{paymentSnapshot,sources}', '[]'::jsonb)) source
        WHERE source->>'sourceKind' = 'PAYABLE_PAYMENT' AND source->>'paymentId' = p."id"
      )
      UNION ALL
      SELECT a."amount", 'GIRO' FROM "pos_expense_supplier_credit_applications" a
      WHERE a."storeId" = ${storeId} AND a."payableId" = ${payable.id} AND a."releasedAt" IS NULL
    ) payments
  `;
  const transferCents = rows.filter(row => row.method === "TRANSFER").reduce((sum, row) => sum + cents(row.amount), 0);
  const paidCents = balance.correctionId ? Math.max(cents(balance.paid), cents(balance.allPaid) - transferCents) : cents(balance.paid);
  const keys = new Map(schedule.map(row => [giroDuePaymentId(purchase.id, row.id, row.dueDate), row.id]));
  const automatic = await tx.$queryRaw<Array<{ id: string; amount: string }>>`
    SELECT p."id", (CASE WHEN EXISTS (
      SELECT 1
      FROM "pos_shopping_request_corrections" c,
        jsonb_array_elements(COALESCE(c."afterSnapshot" #> '{paymentSnapshot,sources}', '[]'::jsonb)) source
      WHERE c."id" = ${balance.correctionId}
        AND source->>'sourceKind' = 'PAYABLE_PAYMENT' AND source->>'paymentId' = p."id"
    ) THEN COALESCE((
      SELECT SUM(a."amount") FROM "pos_shopping_request_correction_allocations" a
      WHERE a."correctionId" = ${balance.correctionId} AND a."sourceKind" = 'PAYABLE_PAYMENT'
        AND a."paymentId" = p."id" AND a."method" = 'GIRO' AND a."paidAt" = p."paidAt"
    ), 0) ELSE p."amount" END)::text AS "amount"
    FROM "pos_supplier_payable_payments" p
    WHERE p."payableId" = ${payable.id} AND p."origin" = 'AUTO'
      AND p."id" IN (${Prisma.join([...keys.keys()])})
  `;
  const settled = new Map(automatic.map(payment => [keys.get(payment.id)!, cents(payment.amount)]));
  const due = planGiroDuePayments(schedule, paidCents, now, settled);
  if (!due.length) return;

  await permitSystemPayablePayment(tx);
  await tx.supplierPayablePayment.createMany({
    data: due.map(row => {
      const key = giroDuePaymentId(purchase.id, row.id, row.dueDate);
      return { id: key, automaticKey: key, payableId: payable.id, amount: row.amountCents / 100,
        paidAt: toDate(row.dueDate), origin: "AUTO", createdById: purchase.createdById };
    }),
    skipDuplicates: true,
  });
}

async function settleBackdated(tx: Tx, storeId: string, purchaseId: string, now: Date) {
  const [purchase] = await tx.$queryRaw<Array<{ id: string; dueDate: string; amount: string; createdById: string }>>`
    SELECT "id", "dueDate"::text, "amount"::text, "createdById"
    FROM "pos_backdated_purchases"
    WHERE "id" = ${purchaseId} AND "storeId" = ${storeId} AND "cancelledAt" IS NULL AND "paymentMethod" = 'GIRO'
    FOR UPDATE
  `;
  if (!purchase) return;
  const payments = await tx.backdatedPurchasePayment.aggregate({
    where: { purchaseId, cancelledAt: null }, _sum: { amount: true },
  });
  const [due] = planGiroDuePayments([
    { id: purchaseId, dueDate: purchase.dueDate, amountCents: cents(purchase.amount) },
  ], cents(payments._sum.amount), now);
  if (!due) return;
  const inserted = await tx.backdatedPurchasePayment.createMany({
    data: [{ id: `giro-due:${purchaseId}:${due.dueDate}`, purchaseId, amount: due.amountCents / 100, paidAt: toDate(due.dueDate),
      requestId: `giro-due:${due.dueDate}`, createdById: purchase.createdById }],
    skipDuplicates: true,
  });
  if (inserted.count) await syncBackdatedPurchaseCorrectionExpenses(tx, purchaseId, storeId, now);
}

export async function reconcileDueGiro(storeId: string, now = new Date()): Promise<void> {
  const today = toDate(calendarDate(new Date(now.getTime() + 7 * 60 * 60 * 1000)));
  const [purchases, backdated] = await Promise.all([
    db.goodsPurchase.findMany({
      where: { storeId, status: "APPROVED", supplierPayable: { is: { storeId, giroHistoryVerifiedAt: { not: null } } }, OR: [
        { paymentMethod: "GIRO", paymentDueDate: { lte: today }, payments: { none: {} } },
        { payments: { some: { method: "GIRO", dueDate: { lte: today } } } },
      ] },
      select: { id: true },
    }),
    db.backdatedPurchase.findMany({
      where: { storeId, cancelledAt: null, paymentMethod: "GIRO", dueDate: { lte: today } },
      select: { id: true },
    }),
  ]);
  for (const { id } of purchases) await db.$transaction(tx => settlePurchase(tx, storeId, id, now));
  for (const { id } of backdated) await db.$transaction(tx => settleBackdated(tx, storeId, id, now));
}
