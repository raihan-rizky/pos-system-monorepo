import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock("@/features/keuangan/services/giro-due-reconciliation", () => ({ reconcileDueGiro: async () => {} }));
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@pos/db';

const connection = process.env.GIRO_TEST_DATABASE_URL;
const schema = `giro_test_${process.pid}_${Date.now()}`;
const mocks = vi.hoisted(() => ({ db: null as PrismaClient | null, storeId: 'store-1', allowed: null as string[] | null, checkWithDb: false }));
vi.mock('@pos/db', async importOriginal => ({ ...(await importOriginal()), get db() { return mocks.db; } }));
vi.mock('@/lib/rbac/guard', () => ({
  requireRole: async () => ({ id: 'user-1', storeId: mocks.storeId }),
  requirePermission: async () => { if (mocks.checkWithDb) await mocks.db!.$queryRaw`SELECT 1`; return { id: 'user-1', storeId: mocks.storeId }; },
  authorizeInTransaction: async (tx: PrismaClient, _actor: unknown, requirements: { resources: { resource: string; action: string }[] }) => { if (mocks.checkWithDb) await tx.$queryRaw`SELECT 1`; return mocks.allowed === null || requirements.resources.every(item => mocks.allowed!.includes(`${item.resource}:${item.action}`)); },
  canAuthenticatedUserAccessPage: async () => true,
  handleAuthError: () => null,
}));
vi.mock('@/lib/logger', () => ({ getLogger: () => ({ error: vi.fn() }) }));

import { GET } from '../route';
import { POST as reconcile } from '../[goodsPurchaseId]/reconcile/route';
import { POST as postPayment } from '../../supplier-payables/[id]/payments/route';
import { loadCorrectionPaymentState } from '@/features/suppliers/shopping-requests/repositories/shopping-request-correction-payment-state';

const request = (body: unknown, key?: string) => new Request('http://localhost/api/finance/giro', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, body: JSON.stringify(body),
});

describe.skipIf(!connection)('giro endpoints on isolated PostgreSQL', () => {
  let admin: PrismaClient;
  let client: PrismaClient;

  async function pay(input: Request, context: { params: Promise<{ id: string }> }) {
    const body = await input.json() as Record<string, unknown>;
    const key = input.headers.get('Idempotency-Key');
    const { id } = await context.params;
    const [saved] = key ? await client.$queryRaw<{ version: string | null }[]>`SELECT "requestLedgerVersion" AS version FROM "pos_supplier_payable_payments" WHERE "requestScope" = ${JSON.stringify([mocks.storeId, key.toLowerCase()])}` : [];
    const [debt] = await client.$queryRaw<{ version: string }[]>`SELECT ("ledgerVersion"::numeric * 2)::text AS version FROM "pos_supplier_payables" WHERE "id" = ${id} AND "storeId" = ${mocks.storeId}`;
    const version = saved ? saved.version : debt?.version;
    return postPayment(new Request(input.url, { method: 'POST', headers: input.headers, body: JSON.stringify({ ...body, ...(version == null ? {} : { expectedLedgerVersion: version }) }) }), context);
  }

  beforeAll(async () => {
    const url = new URL(connection!);
    if (url.hostname !== '127.0.0.1' || !['55443', '15443'].includes(url.port) || url.pathname !== '/postgres') {
      throw new Error('Giro endpoint tests require the dedicated isolated PostgreSQL instance.');
    }
    admin = new PrismaClient({ datasourceUrl: connection });
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    url.searchParams.set('schema', schema);
    client = new PrismaClient({ datasourceUrl: url.toString() });
    mocks.db = client;
    await client.$executeRawUnsafe(`CREATE TYPE "GoodsPurchaseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`);
    await client.$executeRawUnsafe(`CREATE TYPE "PurchasePaymentMethod" AS ENUM ('TRANSFER', 'GIRO')`);
    await client.$executeRawUnsafe(`CREATE TYPE "GoodsPurchaseTotalBasis" AS ENUM ('ORDERED', 'RECEIVED')`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_goods_purchases" (
      "id" text PRIMARY KEY, "storeId" text NOT NULL, "number" text NOT NULL, "supplierNameSnapshot" text NOT NULL,
      "totalAmount" numeric(12,2) NOT NULL, "shoppingRequestId" text NOT NULL, "paymentDueDate" date,
      "status" "GoodsPurchaseStatus" NOT NULL, "paymentMethod" "PurchasePaymentMethod", "statusBeforeCancellation" "GoodsPurchaseStatus",
      "totalBasis" "GoodsPurchaseTotalBasis" DEFAULT 'ORDERED', "initialTransferAmount" numeric(12,2), "initialTransferPaidAt" date
    )`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_goods_purchase_payments" (
      "id" text PRIMARY KEY, "goodsPurchaseId" text NOT NULL REFERENCES "pos_goods_purchases"("id"),
      "method" "PurchasePaymentMethod" NOT NULL, "amount" numeric(12,2) NOT NULL, "dueDate" date, "note" text
    )`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_shopping_request_corrections" (
      "id" text PRIMARY KEY, "storeId" text NOT NULL, "shoppingRequestId" text NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "afterSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb)`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_shopping_request_correction_allocations" (
      "correctionId" text NOT NULL, "sourceKind" text NOT NULL, "paymentId" text NOT NULL,
      "method" "PurchasePaymentMethod" NOT NULL, "amount" numeric(12,2) NOT NULL, "sourceAmount" numeric(12,2) NOT NULL, "paidAt" date NOT NULL,
      "id" text NOT NULL DEFAULT md5(random()::text), "details" jsonb NOT NULL DEFAULT '{}'::jsonb)`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_expense_corrections" (
      "storeId" text NOT NULL, "action" text NOT NULL, "paymentId" text, "before" jsonb NOT NULL)`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_expense_supplier_credit_applications" (
      "storeId" text NOT NULL, "payableId" text NOT NULL, "amount" numeric(12,2) NOT NULL, "releasedAt" timestamp)`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_expenses" (
      "id" text PRIMARY KEY, "storeId" text NOT NULL, "amount" numeric(12,2) NOT NULL,
      "occurredAt" timestamp NOT NULL, "deletedAt" timestamp, "goodsPurchaseId" text, "shoppingRequestId" text
    )`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_supplier_payables" (
      "id" text PRIMARY KEY, "storeId" text NOT NULL, "goodsPurchaseId" text UNIQUE REFERENCES "pos_goods_purchases"("id"),
      "giroHistoryVerifiedAt" timestamptz, "supplierName" text NOT NULL, "amount" numeric(12,2) NOT NULL,
      "debtDate" date NOT NULL, "dueDate" date, "note" text, "createdById" text NOT NULL,
      "createdAt" timestamp NOT NULL DEFAULT now()
    )`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_supplier_payable_payments" (
      "id" text PRIMARY KEY, "payableId" text NOT NULL REFERENCES "pos_supplier_payables"("id"),
      "amount" numeric(12,2) NOT NULL, "paidAt" date NOT NULL, "createdById" text NOT NULL,
      "createdAt" timestamp NOT NULL DEFAULT now(), "requestScope" text UNIQUE,
      "requestPayableId" text, "requestAmount" numeric(12,2), "requestPaidAt" date, "requestResource" text
    )`);
    await client.$executeRawUnsafe(readFileSync(path.resolve(process.cwd(), '../../packages/db/prisma/migrations/20261101130000_giro_payment_expected_balance/migration.sql'), 'utf8'));
    await client.$executeRawUnsafe(`ALTER TABLE "pos_supplier_payable_payments" ADD COLUMN "origin" text NOT NULL DEFAULT 'MANUAL', ADD COLUMN "automaticKey" text UNIQUE`);
    await client.$executeRawUnsafe(`CREATE TABLE "pos_manual_transfer_allocations" (
      "id" text PRIMARY KEY, "storeId" text NOT NULL, "expenseId" text NOT NULL, "payableId" text NOT NULL,
      "paymentId" text UNIQUE NOT NULL, "amount" numeric(12,2) NOT NULL, "createdById" text NOT NULL,
      "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now())`);
    const ledgerMigration = readFileSync(path.resolve(process.cwd(), '../../packages/db/prisma/migrations/20261121030000_payable_ledger_version/migration.sql'), 'utf8');
    for (const statement of ledgerMigration.split('-- statement-break').map(value => value.trim()).filter(Boolean)) await client.$executeRawUnsafe(statement);
    await client.$executeRawUnsafe(`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES
      ('purchase-1','store-1','PB-1','Pemasok',100000,'shopping-1','2026-11-20','APPROVED','GIRO'),
      ('purchase-2','store-2','PB-2','Lain',100000,'shopping-2','2026-11-20','APPROVED','GIRO'),
      ('purchase-3','store-1','PB-3','Pemasok',100000,'shopping-3','2026-11-20','APPROVED','GIRO'),
      ('purchase-4','store-1','PB-4','Pemasok',100000,'shopping-4','2026-11-20','APPROVED','GIRO'),
      ('purchase-5','store-1','PB-5','Pemasok',100000,'shopping-5','2026-11-20','APPROVED','GIRO'),
      ('purchase-6','store-2','PB-6','Pemasok',100000,'shopping-6','2026-11-20','APPROVED','GIRO')`);
    await client.$executeRawUnsafe(`INSERT INTO "pos_expenses" VALUES
      ('expense-1','store-1',100000,'2026-10-09 18:00:00',null,'purchase-1','shopping-1'),
      ('expense-2','store-2',100000,'2026-10-09 18:00:00',null,'purchase-2','shopping-2'),
      ('expense-3','store-1',100000,'2026-10-19 18:00:00',null,'purchase-3','shopping-3')`);
    await client.$executeRawUnsafe(`INSERT INTO "pos_supplier_payables"
      ("id", "storeId", "supplierName", "amount", "debtDate", "createdById") VALUES
      ('manual-early','store-1','Pemasok',100000,'2026-10-01','user-1'),
      ('manual-other-store','store-2','Pemasok',100000,'2026-10-01','user-1')`);
    await client.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('pos.payable_system_payment', '1', true)`;
      await tx.$executeRawUnsafe(`INSERT INTO "pos_supplier_payable_payments" ("id", "payableId", "amount", "paidAt", "createdById")
        VALUES ('historic', 'manual-early', 10000, '2026-10-05', 'user-1')`);
    });
    await client.$executeRawUnsafe(`INSERT INTO "pos_supplier_payables"
      ("id", "storeId", "goodsPurchaseId", "giroHistoryVerifiedAt", "supplierName", "amount", "debtDate", "createdById") VALUES
      ('other-giro','store-1','purchase-4',NOW(),'Pemasok',100000,'2026-10-01','user-1'),
      ('full-giro','store-1','purchase-5',NOW(),'Pemasok',100000,'2026-10-01','user-1'),
      ('store-two-giro','store-2','purchase-6',NOW(),'Pemasok',100000,'2026-10-01','user-1')`);
  });

  afterAll(async () => {
    await client?.$disconnect();
    await admin?.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin?.$disconnect();
    mocks.db = null;
  });

  it('queries only its store and reconciles a real purchase with dated history', async () => {
    const response = await GET(new Request('http://localhost/api/finance/giro'));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.items.map((item: { goodsPurchaseId: string }) => item.goodsPurchaseId)).toEqual(['purchase-1', 'purchase-3']);
    expect(data.items[0]).toMatchObject({ goodsPurchaseId: 'purchase-1', debtDate: '2026-10-10', status: 'UNKNOWN' });
    const result = await reconcile(request({ historyComplete: true, payments: [{ amount: 30000, paidAt: '2026-10-20' }] }),
      { params: Promise.resolve({ goodsPurchaseId: 'purchase-1' }) });
    expect(result.status).toBe(201);
    const body = await result.json();
    expect(body.payableId).toEqual(expect.any(String));
    const listed = await GET(new Request('http://localhost/api/finance/giro'));
    expect((await listed.json()).items[0]).toMatchObject({ status: 'PARTIAL', paid: 30000, remaining: 70000 });
  });

  it('preserves an earlier manual debt date and rejects linking another store', async () => {
    const context = { params: Promise.resolve({ goodsPurchaseId: 'purchase-3' }) };
    const body = { historyComplete: true, payableId: 'manual-other-store', payments: [] };
    expect((await reconcile(request(body), context)).status).toBe(404);
    const result = await reconcile(request({ historyComplete: true, payableId: 'manual-early', expectedPayments: [{ amount: 10000, paidAt: '2026-10-05' }], payments: [{ amount: 5000, paidAt: '2026-10-06' }] }), context);
    expect(result.status).toBe(201);
    const [row] = await client.$queryRaw<{ debtDate: string; goodsPurchaseId: string }[]>`
      SELECT "debtDate"::text, "goodsPurchaseId" FROM "pos_supplier_payables" WHERE "id" = 'manual-early'
    `;
    expect(row).toEqual({ debtDate: '2026-10-01', goodsPurchaseId: 'purchase-3' });
    const items = (await (await GET(new Request('http://localhost/api/finance/giro'))).json()).items;
    expect(items.find((item: { goodsPurchaseId: string }) => item.goodsPurchaseId === 'purchase-3'))
      .toMatchObject({ debtDate: '2026-10-20', payableDebtDate: '2026-10-01', status: 'PARTIAL', paid: 15000, remaining: 85000 });
  });

  it('menerima replay manual setelah rekonsiliasi pada ID yang sama dengan izin asal', async () => {
    await client.$executeRaw`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES ('purchase-origin','store-1','PB-ORIGIN','Pemasok',100000,'shopping-origin','2026-11-20','APPROVED','GIRO')`;
    await client.$executeRaw`INSERT INTO "pos_expenses" VALUES ('expense-origin','store-1',100000,'2026-10-09 18:00:00'::timestamp,null,'purchase-origin','shopping-origin')`;
    await client.$executeRaw`INSERT INTO "pos_supplier_payables" ("id", "storeId", "supplierName", "amount", "debtDate", "createdById") VALUES ('manual-origin','store-1','Pemasok',100000,'2026-10-01'::date,'user-1')`;
    const key = randomUUID();
    const paymentBody = { amount: 30000, paidAt: '2026-10-05', expectedBalance: 100000 };
    const context = { params: Promise.resolve({ id: 'manual-origin' }) };
    try {
      mocks.allowed = ['expense.payable:read', 'expense.payable:update'];
      expect((await pay(request(paymentBody, key), context)).status).toBe(201);
      mocks.allowed = null;
      expect((await reconcile(request({ historyComplete: true, payableId: 'manual-origin', expectedPayments: [{ amount: 30000, paidAt: '2026-10-05' }], payments: [] }), { params: Promise.resolve({ goodsPurchaseId: 'purchase-origin' }) })).status).toBe(201);
      mocks.allowed = ['expense.payable:read', 'expense.payable:update'];
      expect((await pay(request(paymentBody, key), context)).status).toBe(201);
      expect((await pay(request({ ...paymentBody, amount: 40000 }, key), context)).status).toBe(409);
      expect((await pay(request({ ...paymentBody, expectedBalance: 70000 }, randomUUID()), context)).status).toBe(403);
      mocks.allowed = ['expense.giro:update'];
      expect((await pay(request(paymentBody, key), context)).status).toBe(403);
      expect(await client.supplierPayablePayment.count({ where: { payableId: 'manual-origin' } })).toBe(1);
    } finally { mocks.allowed = null; }
  });

  it('rejects reconciliation when permission changes while waiting for the payable lock', async () => {
    await client.$executeRaw`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES ('auth-purchase','store-1','PB-AUTH','Pemasok',100000,'auth-shopping','2026-11-20'::date,'APPROVED','GIRO')`;
    await client.$executeRaw`INSERT INTO "pos_expenses" VALUES ('auth-expense','store-1',100000,'2026-10-09 18:00:00'::timestamp,null,'auth-purchase','auth-shopping')`;
    await client.$executeRaw`INSERT INTO "pos_supplier_payables" ("id", "storeId", "supplierName", "amount", "debtDate", "createdById") VALUES ('auth-manual','store-1','Pemasok',100000,'2026-10-01'::date,'user-1')`;
    let release!: () => void, ready!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const locked = new Promise<void>(resolve => { ready = resolve; });
    const blocker = client.$transaction(async tx => { await tx.$queryRaw`SELECT "id" FROM "pos_supplier_payables" WHERE "id" = 'auth-manual' FOR UPDATE`; ready(); await hold; });
    await locked;
    const result = reconcile(request({ historyComplete: true, payableId: 'auth-manual', expectedPayments: [], payments: [] }), { params: Promise.resolve({ goodsPurchaseId: 'auth-purchase' }) });
    try {
      expect(await Promise.race([result.then(() => true), new Promise<boolean>(resolve => setTimeout(() => resolve(false), 150))])).toBe(false);
      mocks.allowed = [];
    } finally { release(); await blocker; }
    try {
      expect((await result).status).toBe(403);
      const [row] = await client.$queryRaw<{ goodsPurchaseId: string | null }[]>`SELECT "goodsPurchaseId" FROM "pos_supplier_payables" WHERE "id" = 'auth-manual'`;
      expect(row.goodsPurchaseId).toBeNull();
    } finally { mocks.allowed = null; }
  });

  it('reconciles using one database connection without a global query inside the transaction', async () => {
    const singleUrl = new URL(connection!); singleUrl.searchParams.set('schema', schema); singleUrl.searchParams.set('connection_limit', '1');
    const single = new PrismaClient({ datasourceUrl: singleUrl.toString() });
    await client.$executeRaw`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES ('one-purchase','store-1','PB-ONE','Pemasok',100000,'one-shopping','2026-11-20'::date,'APPROVED','GIRO')`;
    await client.$executeRaw`INSERT INTO "pos_expenses" VALUES ('one-expense','store-1',100000,'2026-10-09 18:00:00'::timestamp,null,'one-purchase','one-shopping')`;
    mocks.db = single; mocks.checkWithDb = true;
    try {
      expect((await reconcile(request({ historyComplete: true, payments: [] }), { params: Promise.resolve({ goodsPurchaseId: 'one-purchase' }) })).status).toBe(201);
    } finally { mocks.db = client; mocks.checkWithDb = false; await single.$disconnect(); }
  }, 15_000);

  it('rejects a stale reconciliation after a concurrent manual payment commits', async () => {
    await client.$executeRaw`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES ('purchase-race','store-1','PB-RACE','Pemasok',100000,'shopping-race','2026-11-20','APPROVED','GIRO')`;
    await client.$executeRaw`INSERT INTO "pos_expenses" VALUES ('expense-race','store-1',100000,'2026-10-09 18:00:00'::timestamp,null,'purchase-race','shopping-race')`;
    await client.$executeRaw`INSERT INTO "pos_supplier_payables" ("id", "storeId", "supplierName", "amount", "debtDate", "createdById") VALUES ('manual-race','store-1','Pemasok',100000,'2026-10-01'::date,'user-1')`;

    let releaseLock!: () => void;
    let lockAcquired!: () => void;
    const locked = new Promise<void>(resolve => { lockAcquired = resolve; });
    const release = new Promise<void>(resolve => { releaseLock = resolve; });
    const blocker = client.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "pos_supplier_payables" WHERE "id" = 'manual-race' FOR UPDATE`;
      lockAcquired();
      await release;
    }, { timeout: 15_000 });
    await locked;
    const payment = pay(request({ amount: 30000, paidAt: '2026-10-20', expectedBalance: '100000' }, randomUUID()), { params: Promise.resolve({ id: 'manual-race' }) });
    let reconciliation!: Promise<Response>;
    try {
      const waitForBlockedRequests = async (count: number) => {
        const deadline = Date.now() + 5000;
        let waiting = 0;
        while (waiting < count && Date.now() < deadline) {
          const [state] = await client.$queryRaw<{ waiting: number }[]>`SELECT COUNT(*)::int AS waiting FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE '%pos_supplier_payables%' AND query LIKE '%FOR UPDATE%'`;
          waiting = state.waiting;
          if (waiting < count) await new Promise(resolve => setTimeout(resolve, 25));
        }
        expect(waiting).toBeGreaterThanOrEqual(count);
      };
      await waitForBlockedRequests(1);
      reconciliation = reconcile(request({ historyComplete: true, payableId: 'manual-race', expectedPayments: [], payments: [{ amount: 30000, paidAt: '2026-10-20' }] }),
        { params: Promise.resolve({ goodsPurchaseId: 'purchase-race' }) });
      await waitForBlockedRequests(2);
    } finally {
      releaseLock();
      await blocker;
    }
    expect((await payment).status).toBe(201);
    const result = await reconciliation;
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({ code: 'HistoryChanged' });
    const rows = await client.$queryRaw<{ amount: string }[]>`SELECT "amount"::text FROM "pos_supplier_payable_payments" WHERE "payableId" = 'manual-race'`;
    expect(rows).toEqual([{ amount: '30000.00' }]);
    const [payable] = await client.$queryRaw<{ goodsPurchaseId: string | null }[]>`SELECT "goodsPurchaseId" FROM "pos_supplier_payables" WHERE "id" = 'manual-race'`;
    expect(payable.goodsPurchaseId).toBeNull();
  }, 20_000);

  it('serializes concurrent payments so their total cannot exceed the debt', async () => {
    const [debt] = await client.$queryRaw<{ id: string }[]>`SELECT "id" FROM "pos_supplier_payables" WHERE "goodsPurchaseId" = 'purchase-1'`;
    const context = { params: Promise.resolve({ id: debt.id }) };
    const responses = await Promise.all([
      pay(request({ amount: 30000, paidAt: '2026-10-21', expectedBalance: '70000' }, randomUUID()), context),
      pay(request({ amount: 30000, paidAt: '2026-10-21', expectedBalance: '70000' }, randomUUID()), context),
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    const conflict = responses.find(response => response.status === 409)!;
    expect(await conflict.json()).toMatchObject({ code: 'BalanceChanged' });
    const [total] = await client.$queryRaw<{ paid: string }[]>`SELECT SUM("amount")::text AS paid FROM "pos_supplier_payable_payments" WHERE "payableId" = ${debt.id}`;
    expect(total.paid).toBe('60000.00');
  });

  it('records a concurrent retry once and returns success for both requests', async () => {
    const context = { params: Promise.resolve({ id: 'manual-early' }) };
    const key = randomUUID();
    const responses = await Promise.all([
      pay(request({ amount: 20000, paidAt: '2026-10-22', expectedBalance: '85000' }, key), context),
      pay(request({ amount: 20000, paidAt: '2026-10-22', expectedBalance: '85000' }, key), context),
    ]);
    expect(responses.map(response => response.status)).toEqual([201, 201]);
    const rows = await client.$queryRaw<{ amount: string }[]>`SELECT "amount"::text FROM "pos_supplier_payable_payments" WHERE "requestScope" = ${JSON.stringify(['store-1', key])}`;
    expect(rows).toEqual([{ amount: '20000.00' }]);
    expect((await pay(request({ amount: 21000, paidAt: '2026-10-22', expectedBalance: '85000' }, key), context)).status).toBe(409);
    expect((await pay(request({ amount: 20000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), { params: Promise.resolve({ id: 'other-giro' }) })).status).toBe(409);
  });

  it('rejects simultaneous use of one key for different payables', async () => {
    const key = randomUUID();
    const responses = await Promise.all([
      pay(request({ amount: 1000, paidAt: '2026-10-22', expectedBalance: '65000' }, key), { params: Promise.resolve({ id: 'manual-early' }) }),
      pay(request({ amount: 1000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), { params: Promise.resolve({ id: 'other-giro' }) }),
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    const rows = await client.$queryRaw<{ id: string }[]>`SELECT "id" FROM "pos_supplier_payable_payments" WHERE "requestScope" = ${JSON.stringify(['store-1', key])}`;
    expect(rows).toHaveLength(1);
  });

  it('accepts a retry even after the payment made the balance zero', async () => {
    const context = { params: Promise.resolve({ id: 'full-giro' }) };
    const key = randomUUID();
    expect((await pay(request({ amount: 100000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), context)).status).toBe(201);
    expect((await pay(request({ amount: 100000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), context)).status).toBe(201);
    expect((await pay(request({ amount: 100000, paidAt: '2026-10-22', expectedBalance: '50000' }, key), context)).status).toBe(409);
    const rows = await client.$queryRaw<{ id: string }[]>`SELECT "id" FROM "pos_supplier_payable_payments" WHERE "payableId" = 'full-giro'`;
    expect(rows).toHaveLength(1);
  });

  it('isolates identical idempotency keys across stores', async () => {
    const key = randomUUID();
    try {
      const [balance] = await client.$queryRaw<{ remaining: string }[]>`SELECT (d."amount" - COALESCE(SUM(p."amount"), 0))::text AS remaining FROM "pos_supplier_payables" d LEFT JOIN "pos_supplier_payable_payments" p ON p."payableId" = d."id" WHERE d."id" = 'other-giro' GROUP BY d."amount"`;
      expect((await pay(request({ amount: 1000, paidAt: '2026-10-22', expectedBalance: balance.remaining }, key), { params: Promise.resolve({ id: 'other-giro' }) })).status).toBe(201);
      mocks.storeId = 'store-2';
      expect((await pay(request({ amount: 1000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), { params: Promise.resolve({ id: 'store-two-giro' }) })).status).toBe(201);
    } finally { mocks.storeId = 'store-1'; }
    const rows = await client.$queryRaw<{ requestScope: string }[]>`SELECT "requestScope" FROM "pos_supplier_payable_payments" WHERE "requestScope" IN (${JSON.stringify(['store-1', key])}, ${JSON.stringify(['store-2', key])})`;
    expect(rows).toHaveLength(2);
  });

  it('lists every scheduled giro, excludes transfer-only purchases, and caps mixed debt at its giro subtotal', async () => {
    try {
      await client.$executeRawUnsafe(`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod") VALUES
        ('multi-giro','store-1','PB-MG','Contoh',100000,'shopping-mg','2026-11-14','APPROVED','GIRO'),
        ('multi-mixed','store-1','PB-MX','Contoh',100000,'shopping-mx',null,'APPROVED',null),
        ('multi-transfer','store-1','PB-MT','Contoh',100000,'shopping-mt',null,'APPROVED','TRANSFER')`);
      await client.$executeRawUnsafe(`INSERT INTO "pos_expenses" VALUES
        ('expense-mg','store-1',100000,'2026-10-09 18:00:00',null,'multi-giro','shopping-mg'),
        ('expense-mx','store-1',100000,'2026-10-09 18:00:00',null,'multi-mixed','shopping-mx'),
        ('expense-mt','store-1',100000,'2026-10-09 18:00:00',null,'multi-transfer','shopping-mt')`);
      await client.$executeRawUnsafe(`INSERT INTO "pos_goods_purchase_payments" VALUES
        ('mg-1','multi-giro','GIRO',30000,'2026-11-14',null), ('mg-2','multi-giro','GIRO',70000,'2026-12-07',null),
        ('mx-1','multi-mixed','TRANSFER',40000,null,null), ('mx-2','multi-mixed','GIRO',20000,'2026-11-14',null),
        ('mx-3','multi-mixed','GIRO',40000,'2026-12-07',null), ('mt-1','multi-transfer','TRANSFER',100000,null,null)`);
      const response = await GET(new Request('http://localhost/api/finance/giro'));
      expect(response.status).toBe(200);
      const { items } = await response.json();
      expect(items.find((item: { goodsPurchaseId: string }) => item.goodsPurchaseId === 'multi-transfer')).toBeUndefined();
      expect(items.find((item: { goodsPurchaseId: string }) => item.goodsPurchaseId === 'multi-giro')).toMatchObject({
        amount: 100000, schedule: [{ amount: 30000, dueDate: '2026-11-14' }, { amount: 70000, dueDate: '2026-12-07' }],
      });
      expect(items.find((item: { goodsPurchaseId: string }) => item.goodsPurchaseId === 'multi-mixed')).toMatchObject({
        amount: 60000, dueDate: '2026-11-14', schedule: [{ amount: 20000 }, { amount: 40000 }],
      });
      const context = { params: Promise.resolve({ goodsPurchaseId: 'multi-mixed' }) };
      expect((await reconcile(request({ historyComplete: true, payments: [{ amount: 61000, paidAt: '2026-10-20' }] }), context)).status).toBe(422);
      expect((await reconcile(request({ historyComplete: true, payments: [{ amount: 10000, paidAt: '2026-10-20' }] }), context)).status).toBe(201);
      const [payable] = await client.$queryRaw<{ amount: string; dueDate: string }[]>`SELECT "amount"::text, "dueDate"::text FROM "pos_supplier_payables" WHERE "goodsPurchaseId"='multi-mixed'`;
      expect(payable).toEqual({ amount: '60000.00', dueDate: '2026-11-14' });
    } finally {
      await client.$executeRawUnsafe(`DELETE FROM "pos_supplier_payable_payments" WHERE "payableId" IN (SELECT id FROM "pos_supplier_payables" WHERE "goodsPurchaseId" LIKE 'multi-%')`);
      await client.$executeRawUnsafe(`DELETE FROM "pos_supplier_payables" WHERE "goodsPurchaseId" LIKE 'multi-%'`);
      await client.$executeRawUnsafe(`DELETE FROM "pos_expenses" WHERE "goodsPurchaseId" LIKE 'multi-%'`);
      await client.$executeRawUnsafe(`DELETE FROM "pos_goods_purchase_payments" WHERE "goodsPurchaseId" LIKE 'multi-%'`);
      await client.$executeRawUnsafe(`DELETE FROM "pos_goods_purchases" WHERE id LIKE 'multi-%'`);
    }
  });

  it('keeps corrected future allocations out of today’s balance until the WIB payment date', async () => {
    await client.$executeRaw`INSERT INTO "pos_goods_purchases" ("id", "storeId", "number", "supplierNameSnapshot", "totalAmount", "shoppingRequestId", "paymentDueDate", "status", "paymentMethod", "initialTransferAmount", "initialTransferPaidAt") VALUES ('future-purchase','store-1','PB-FUTURE','Pemasok',100000,'shopping-future','2026-12-05'::date,'APPROVED','GIRO',60000,'2026-12-05'::date)`;
    await client.$executeRaw`INSERT INTO "pos_expenses" VALUES ('future-expense','store-1',100000,'2026-11-05 00:00:00'::timestamp,null,'future-purchase','shopping-future')`;
    await client.$executeRaw`INSERT INTO "pos_supplier_payables" ("id", "storeId", "goodsPurchaseId", "giroHistoryVerifiedAt", "supplierName", "amount", "debtDate", "createdById") VALUES ('future-debt','store-1','future-purchase',NOW(),'Pemasok',100000,'2026-11-05'::date,'user-1')`;
    await client.$executeRaw`INSERT INTO "pos_shopping_request_corrections" ("id", "storeId", "shoppingRequestId", "afterSnapshot") VALUES ('future-correction','store-1','shopping-future','{"paymentSnapshot":{"sources":[{"sourceKind":"TRANSFER_EXPENSE","paymentId":"future-expense","amount":"60000.00","paidAt":"2026-12-05"}],"allocations":[{"sourceKind":"TRANSFER_EXPENSE","paymentId":"future-expense","amount":"40000.00","method":"GIRO"},{"sourceKind":"TRANSFER_EXPENSE","paymentId":"future-expense","amount":"20000.00","method":"TRANSFER"}]}}'::jsonb)`;
    await client.$executeRaw`INSERT INTO "pos_shopping_request_correction_allocations" VALUES
      ('future-correction','TRANSFER_EXPENSE','future-expense','GIRO',40000,60000,'2026-12-05'::date),
      ('future-correction','TRANSFER_EXPENSE','future-expense','TRANSFER',20000,60000,'2026-12-05'::date)`;
    await client.$executeRaw`INSERT INTO "pos_expense_supplier_credit_applications" VALUES ('store-1','future-debt',5000,null)`;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-04T16:59:59.000Z'));
      const before = (await (await GET(new Request('http://localhost/api/finance/giro'))).json()).items.find((item: { number: string }) => item.number === 'PB-FUTURE');
      expect(before).toMatchObject({ status: 'PARTIAL', remaining: 95000, availableToPay: 35000, totalPaid: 0, creditApplied: 5000,
        futurePayments: [{ id: 'TRANSFER_EXPENSE:future-expense', amount: 60000, paidAt: '2026-12-05' }] });
      const context = { params: Promise.resolve({ id: 'future-debt' }) };
      const state = await client.$transaction(tx => loadCorrectionPaymentState(tx, { storeId: 'store-1', purchaseId: 'future-purchase' }));
      expect(state.paid).toBe('60000.00');
      expect((await pay(request({ amount: 35000, paidAt: '2026-12-04', expectedBalance: '95000' }, randomUUID()), context)).status).toBe(201);
      const afterPayment = (await (await GET(new Request('http://localhost/api/finance/giro'))).json()).items.find((item: { number: string }) => item.number === 'PB-FUTURE');
      expect(afterPayment).toMatchObject({ status: 'PARTIAL', remaining: 60000, availableToPay: 0, totalPaid: 35000 });
      expect((await pay(request({ amount: 1, paidAt: '2026-12-04', expectedBalance: '60000' }, randomUUID()), context)).status).toBe(422);
      vi.setSystemTime(new Date('2026-12-04T17:00:00.000Z'));
      const onDate = (await (await GET(new Request('http://localhost/api/finance/giro'))).json()).items.find((item: { number: string }) => item.number === 'PB-FUTURE');
      expect(onDate).toMatchObject({ status: 'PAID', remaining: 0, availableToPay: 0, totalPaid: 95000, futurePayments: [] });
    } finally {
      vi.useRealTimers();
    }
  });

  it('replays a legacy request without inventing its missing expected balance', async () => {
    const key = randomUUID();
    await client.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('pos.payable_system_payment', '1', true)`;
      await tx.$executeRaw`INSERT INTO "pos_supplier_payable_payments" ("id", "payableId", "amount", "paidAt", "createdById", "requestScope") VALUES ('legacy-request', 'other-giro', 1000, '2026-10-22'::date, 'user-1', NULL)`;
    });
    await client.$executeRaw`UPDATE "pos_supplier_payable_payments" SET "requestScope" = ${JSON.stringify(['store-1', key])} WHERE "id" = 'legacy-request'`;
    const context = { params: Promise.resolve({ id: 'other-giro' }) };
    expect((await pay(request({ amount: 1000, paidAt: '2026-10-22' }, key), context)).status).toBe(201);
    expect((await pay(request({ amount: 1000, paidAt: '2026-10-22', expectedBalance: '100000' }, key), context)).status).toBe(409);
    const rows = await client.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM "pos_supplier_payable_payments" WHERE "requestScope" = ${JSON.stringify(['store-1', key])}`;
    expect(Number(rows[0].count)).toBe(1);
  });
});
