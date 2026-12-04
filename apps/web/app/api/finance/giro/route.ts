import { NextResponse } from 'next/server';
import { db } from '@pos/db';
import { apiError } from '@/lib/api/responses';
import { canAuthenticatedUserAccessPage, handleAuthError, requirePermission } from '@/lib/rbac/guard';
import { getLogger } from '@/lib/logger';
import { jakartaToday } from '@/features/keuangan/helpers/supplier-payable-input';
import { summarizeGiro } from '@/features/keuangan/helpers/giro-ledger';
import { reconcileDueGiro } from '@/features/keuangan/services/giro-due-reconciliation';
import { projectPayableLedger, type ManualPayablePayment } from '@/features/keuangan/helpers/payable-ledger';

export const dynamic = 'force-dynamic';
const log = getLogger('api:finance:giro');
type Payment = { id: string; amount: string; paidAt: string };
type PurchasePayment = Payment & { method: 'TRANSFER' | 'GIRO' | 'MIXED'; transferAmount?: string | null };
type GiroRow = {
  goodsPurchaseId: string; number: string; supplierName: string; amount: string;
  shoppingRequestId: string | null; plannedTransfer: string | null;
  debtDate: string | null; dueDate: string | null; payableId: string | null; payableDebtDate: string | null;
  historyVerifiedAt: Date | null; payableNote: string | null; ledgerVersion: string | null; payments: Payment[];
  schedule?: { id: string; amount: string; dueDate: string; note: string | null }[];
  correctionId: string | null; payableAmount: string | null; effectivePayments: PurchasePayment[]; credited: string;
};
type ManualRow = {
  id: string; ledgerVersion: string; supplierName: string; amount: string; debtDate: string;
  dueDate: string | null; note: string | null; payments: Array<Payment & { origin?: ManualPayablePayment['origin'] }>;
};

export async function GET(request: Request): Promise<Response> {
  try {
    const summaryOnly = new URL(request.url).searchParams.get('summary') === '1';
    const user = await requirePermission("expense.giro", "read");
    if (!user.storeId) return apiError('Toko pengguna belum tersedia.', 403, { code: 'Forbidden' });
    if (!await canAuthenticatedUserAccessPage(user, '/keuangan')) return apiError('Akses halaman Keuangan diperlukan.', 403, { code: 'Forbidden' });
    let canReadManualPayables = false;
    try {
      const authorized = await requirePermission('expense.payable', 'read');
      if (authorized.id !== user.id || authorized.storeId !== user.storeId || authorized.role !== user.role) return apiError('Sesi pengguna berubah. Muat ulang dan coba lagi.', 403, { code: 'Forbidden' });
      canReadManualPayables = true;
    } catch (error) {
      if (summaryOnly || handleAuthError(error)?.status !== 403) throw error;
    }
    const today = jakartaToday();
    await reconcileDueGiro(user.storeId);
    const giroQuery = db.$queryRaw<GiroRow[]>`
      SELECT g."id" AS "goodsPurchaseId", g."number", g."supplierNameSnapshot" AS "supplierName",
        CASE WHEN g."status" = 'APPROVED' AND EXISTS (
          SELECT 1 FROM "pos_shopping_requests" request
          WHERE request."id" = g."shoppingRequestId" AND request."storeId" = g."storeId" AND request."status" <> 'CANCELLED'
        ) AND NOT EXISTS (
          SELECT 1 FROM "pos_goods_purchases" other
          WHERE other."shoppingRequestId" = g."shoppingRequestId" AND other."storeId" = g."storeId"
            AND other."status" = 'APPROVED' AND other."id" <> g."id"
        ) THEN g."shoppingRequestId" ELSE NULL END AS "shoppingRequestId", s."transferAmount"::text AS "plannedTransfer",
        (CASE WHEN s."count" > 0 THEN s."giroAmount" ELSE g."totalAmount" END)::text AS "amount", e."debtDate", (CASE WHEN s."count" > 0 THEN s."dueDate" ELSE g."paymentDueDate" END)::text AS "dueDate",
        d."id" AS "payableId", (d."ledgerVersion"::numeric * 2)::text AS "ledgerVersion", d."amount"::text AS "payableAmount", d."debtDate"::text AS "payableDebtDate", d."note" AS "payableNote", d."giroHistoryVerifiedAt" AS "historyVerifiedAt", correction."id" AS "correctionId", p."payments", effective."effectivePayments", credit."credited", s."schedule"
      FROM "pos_goods_purchases" g
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS "count", SUM(pay."amount") FILTER (WHERE pay."method"::text = 'GIRO') AS "giroAmount",
          COUNT(*) FILTER (WHERE pay."method"::text = 'TRANSFER') AS "transferCount",
          SUM(pay."amount") FILTER (WHERE pay."method"::text = 'TRANSFER') AS "transferAmount",
          MIN(pay."dueDate") FILTER (WHERE pay."method"::text = 'GIRO') AS "dueDate",
          COALESCE(json_agg(json_build_object('id', pay."id", 'amount', pay."amount"::text, 'dueDate', pay."dueDate"::text, 'note', pay."note")
            ORDER BY pay."dueDate", pay."id") FILTER (WHERE pay."method"::text = 'GIRO'), '[]'::json) AS "schedule"
        FROM "pos_goods_purchase_payments" pay WHERE pay."goodsPurchaseId" = g."id"
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT x."id", x."amount", (((x."occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta')::date)::text AS "debtDate"
        FROM "pos_expenses" x
        WHERE x."storeId" = g."storeId" AND x."deletedAt" IS NULL AND x."amount" = g."totalAmount"
          AND (x."goodsPurchaseId" = g."id" OR (x."goodsPurchaseId" IS NULL AND x."shoppingRequestId" = g."shoppingRequestId"
            AND NOT EXISTS (SELECT 1 FROM "pos_goods_purchases" other
              WHERE other."storeId" = g."storeId" AND other."shoppingRequestId" = g."shoppingRequestId"
                AND (other."status" = 'APPROVED' OR (other."status" = 'CANCELLED' AND other."statusBeforeCancellation" = 'APPROVED')) AND other."id" <> g."id")))
        ORDER BY (x."goodsPurchaseId" = g."id") DESC NULLS LAST, x."occurredAt" ASC LIMIT 1
      ) e ON true
      LEFT JOIN "pos_supplier_payables" d ON d."goodsPurchaseId" = g."id" AND d."storeId" = g."storeId"
      LEFT JOIN LATERAL (
        SELECT c."id", c."afterSnapshot" FROM "pos_shopping_request_corrections" c
        WHERE c."storeId" = g."storeId" AND c."shoppingRequestId" = g."shoppingRequestId"
        ORDER BY c."createdAt" DESC, c."id" DESC LIMIT 1
      ) correction ON true
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(json_build_object('id', pay."id", 'amount', pay."amount"::text, 'paidAt', pay."paidAt"::text)
          ORDER BY pay."paidAt", pay."id"), '[]'::json) AS "payments"
        FROM (
          SELECT CASE WHEN a."sourceKind" = 'PAYABLE_PAYMENT' THEN a."paymentId"
            ELSE a."sourceKind" || ':' || a."paymentId" END AS "id", SUM(a."amount") AS "amount", a."paidAt"
          FROM "pos_shopping_request_correction_allocations" a WHERE a."correctionId" = correction."id" AND a."method" = 'GIRO'
          GROUP BY a."sourceKind", a."paymentId", a."paidAt" HAVING SUM(a."amount") > 0
          UNION ALL
          SELECT pay."id", pay."amount", pay."paidAt" FROM "pos_supplier_payable_payments" pay
          WHERE pay."payableId" = d."id" AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(correction."afterSnapshot" #> '{paymentSnapshot,sources}', '[]'::jsonb)) source
            WHERE source->>'sourceKind' = 'PAYABLE_PAYMENT' AND source->>'paymentId' = pay."id"
          )
        ) pay
      ) p ON true
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(json_build_object('id', paid."id", 'amount', paid."amount"::text, 'paidAt', paid."paidAt"::text, 'method', paid."method", 'transferAmount', paid."transferAmount"::text)
          ORDER BY paid."paidAt", paid."id") FILTER (WHERE paid."amount" > 0), '[]'::json) AS "effectivePayments"
        FROM (
          SELECT source."id", SUM(source."amount") AS "amount", source."paidAt",
            CASE WHEN COUNT(DISTINCT source."method") > 1 THEN 'MIXED' ELSE MIN(source."method") END AS "method",
            SUM(source."amount") FILTER (WHERE source."method" = 'TRANSFER') AS "transferAmount"
          FROM (
            SELECT CASE WHEN a."sourceKind" = 'PAYABLE_PAYMENT' THEN a."paymentId"
              ELSE a."sourceKind" || ':' || a."paymentId" END AS "id", a."amount", a."paidAt", a."method"::text AS "method"
            FROM "pos_shopping_request_correction_allocations" a WHERE a."correctionId" = correction."id"
            UNION ALL
            SELECT pay."id", pay."amount", pay."paidAt", 'GIRO' FROM "pos_supplier_payable_payments" pay
            WHERE pay."payableId" = d."id" AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(COALESCE(correction."afterSnapshot" #> '{paymentSnapshot,sources}', '[]'::jsonb)) source
              WHERE source->>'sourceKind' = 'PAYABLE_PAYMENT' AND source->>'paymentId' = pay."id"
            )
            UNION ALL
            SELECT 'TRANSFER_EXPENSE:' || e."id", COALESCE(g."initialTransferAmount", CASE
              WHEN s."transferCount" > 0 THEN s."transferAmount"
              WHEN g."paymentMethod" = 'TRANSFER' AND g."totalBasis" = 'ORDERED' THEN e."amount"
              ELSE 0 END), COALESCE(g."initialTransferPaidAt", e."debtDate"::date), 'TRANSFER'
            WHERE correction."id" IS NOT NULL AND e."id" IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(COALESCE(correction."afterSnapshot" #> '{paymentSnapshot,sources}', '[]'::jsonb)) source
              WHERE source->>'sourceKind' = 'TRANSFER_EXPENSE' AND source->>'paymentId' = e."id"
            )
          ) source
          GROUP BY source."id", source."paidAt"
        ) paid
      ) effective ON true
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(a."amount"), 0)::text AS credited
        FROM "pos_expense_supplier_credit_applications" a
        WHERE a."storeId" = g."storeId" AND a."payableId" = d."id" AND a."releasedAt" IS NULL
      ) credit ON true
      WHERE g."storeId" = ${user.storeId} AND (g."status" = 'APPROVED' OR (g."status" = 'CANCELLED' AND g."statusBeforeCancellation" = 'APPROVED')) AND ((s."count" > 0 AND s."giroAmount" > 0) OR (s."count" = 0 AND g."paymentMethod" = 'GIRO'))
        AND NOT EXISTS (
          SELECT 1 FROM "pos_expense_corrections" finance_cancel
          WHERE finance_cancel."storeId" = g."storeId" AND finance_cancel."action" = 'CANCEL'
            AND finance_cancel."paymentId" IS NULL AND finance_cancel."before"->>'purchaseId' = g."id"
        )
        AND (e."debtDate" IS NOT NULL OR EXISTS (
          SELECT 1 FROM "pos_expenses" legacy WHERE legacy."storeId" = g."storeId" AND legacy."deletedAt" IS NULL
            AND (legacy."goodsPurchaseId" = g."id" OR
              (legacy."goodsPurchaseId" IS NULL AND legacy."shoppingRequestId" = g."shoppingRequestId"))
        ))
      ORDER BY "dueDate" ASC NULLS LAST, g."number", g."id"
    `;
    const manualQuery = canReadManualPayables ? db.$queryRaw<ManualRow[]>`
      SELECT d."id", (d."ledgerVersion"::numeric * 2 + CASE WHEN d."dueDate" IS NOT NULL AND d."dueDate" <= ${today}::date THEN 1 ELSE 0 END)::text AS "ledgerVersion", d."supplierName", d."amount"::text AS "amount", d."debtDate"::text AS "debtDate",
        d."dueDate"::text AS "dueDate", d."note", p."payments"
      FROM "pos_supplier_payables" d
      LEFT JOIN LATERAL (
        SELECT COALESCE(json_agg(json_build_object('id', pay."id", 'amount', pay."amount"::text, 'paidAt', pay."paidAt"::text, 'origin', pay."origin"::text)
          ORDER BY pay."paidAt", pay."createdAt", pay."id"), '[]'::json) AS "payments"
        FROM "pos_supplier_payable_payments" pay WHERE pay."payableId" = d."id"
      ) p ON true
      WHERE d."storeId" = ${user.storeId} AND d."goodsPurchaseId" IS NULL
      ORDER BY d."debtDate" DESC, d."createdAt" DESC, d."id"
    ` : null;
    const [rows, manual] = summaryOnly && manualQuery
      ? await db.$transaction([giroQuery, manualQuery], { isolationLevel: 'RepeatableRead' })
      : await Promise.all([giroQuery, manualQuery ?? []]);
    const items = rows.map(({ amount, historyVerifiedAt, correctionId, payableAmount, plannedTransfer, effectivePayments: rawEffectivePayments, credited, payments: rawPayments, schedule: rawSchedule, ...row }) => {
      const schedule = (rawSchedule ?? []).map(payment => ({ ...payment, amount: Number(payment.amount) }));
      const payments = rawPayments.map(payment => ({ ...payment, amount: Number(payment.amount) }));
      if (!row.debtDate) return { ...row, schedule, amount: Number(amount), payments, status: 'UNKNOWN', paid: null, remaining: null, historyIssue: true };
      try {
        const corrected = Boolean(correctionId);
        if (corrected && (payableAmount === null || payableAmount === undefined || !Array.isArray(rawEffectivePayments))) throw new Error('Saldo pembelian terkoreksi tidak tersedia.');
        const total = corrected ? Number(payableAmount) : Number(amount);
        const creditApplied = Number(credited ?? 0);
        const cashPayments = corrected
          ? rawEffectivePayments.map(({ transferAmount, ...payment }) => ({
            ...payment,
            amount: Number(payment.amount),
            ...(transferAmount != null ? { transferAmount: Number(transferAmount) } : {}),
          }))
          : payments.map(payment => ({ ...payment, method: 'GIRO' as const }));
        const cashBalance = summarizeGiro(total, cashPayments, Boolean(historyVerifiedAt), today, { allowCorrection: corrected });
        const balancePayments = creditApplied > 0 ? [...cashPayments, { amount: creditApplied, paidAt: today }] : cashPayments;
        const balance = creditApplied > 0 ? summarizeGiro(total, balancePayments, Boolean(historyVerifiedAt), today, { allowCorrection: corrected }) : cashBalance;
        const committedBalance = summarizeGiro(total, balancePayments, Boolean(historyVerifiedAt), '9999-12-31', { allowCorrection: corrected });
        const giroPaid = corrected ? summarizeGiro(Number(amount), payments, Boolean(historyVerifiedAt), today, { allowCorrection: true }).paid : cashBalance.paid;
        const purchasePayments = balance.remaining === null ? [] : cashPayments.filter(payment => payment.paidAt <= today);
        const futurePayments = cashPayments.filter(payment => payment.paidAt > today);
        return {
          ...row, schedule, amount: Number(amount), payments, ...balance, paid: giroPaid, creditApplied,
          balanceTotal: total, totalPaid: cashBalance.paid, plannedTransfer: Number(plannedTransfer ?? 0),
          purchasePayments, availableToPay: committedBalance.remaining, futurePayments,
          balanceIncludesOtherMethods: corrected, historyIssue: false,
        };
      } catch (error) {
        log.error('Riwayat pembayaran giro tidak konsisten', error);
        return { ...row, schedule, amount: Number(amount), payments, status: 'UNKNOWN', paid: null, remaining: null, historyIssue: true };
      }
    });
    const manualBalances = manual.map(({ amount, payments: rawPayments, ...row }) => {
      const amountCents = Math.round(Number(amount) * 100);
      const ledger = projectPayableLedger({ payableId: row.id, amountCents, debtDate: row.debtDate,
        dueDate: row.dueDate, todayWib: today, payments: rawPayments.map(payment => ({ id: payment.id, paidAt: payment.paidAt,
          amountCents: Math.round(Number(payment.amount) * 100), origin: payment.origin ?? 'MANUAL' })) });
      return { row, amountCents, ledger };
    });
    const options = { headers: { 'Cache-Control': 'private, no-store' } };
    if (summaryOnly) {
      let giroCents = 0;
      let unknownGiroCount = 0;
      for (const { debtDate, remaining } of items) {
        if (debtDate && debtDate > today) continue;
        if (remaining === null) unknownGiroCount++;
        else giroCents += Math.round(remaining * 100);
      }
      const manualCents = manualBalances.reduce((total, { ledger }) => total + ledger.remainingCents, 0);
      return NextResponse.json({
        asOf: today,
        total: unknownGiroCount === 0 ? (giroCents + manualCents) / 100 : null,
        giroKnown: giroCents / 100,
        manual: manualCents / 100,
        unknownGiroCount,
      }, options);
    }
    const manualPayables = manualBalances.map(({ row, amountCents, ledger }) => {
      const payments = ledger.payments.map(payment => ({ id: payment.id, paidAt: payment.paidAt, amount: payment.amountCents / 100, origin: payment.origin }));
      const paid = (amountCents - ledger.remainingCents) / 100;
      return { ...row, amount: amountCents / 100, paid, payments };
    });
    return NextResponse.json({ items, manualPayables, asOf: today }, options);
  } catch (error) {
    const authError = handleAuthError(error);
    if (authError) return authError;
    log.error('Gagal memuat giro', error);
    return apiError('Daftar giro belum dapat dimuat. Silakan coba lagi.', 500, { code: 'InternalError' });
  }
}
