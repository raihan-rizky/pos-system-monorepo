import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMonthlyWorkbook } from '../../helpers/monthly-workbook';
import { getMonthlyFinancialReport } from '../monthly-report';

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn() },
  expense: { findMany: vi.fn() },
  customerReceivable: { findMany: vi.fn() },
  backdatedPurchase: { findMany: vi.fn() },
  manualIncome: { findMany: vi.fn() },
  supplierPayable: { findMany: vi.fn() },
}));
vi.mock('@pos/db', async importOriginal => ({
  Prisma: (await importOriginal<typeof import('@pos/db')>()).Prisma,
  db: { $transaction: async (read: (client: typeof db) => unknown) => read(db) },
}));
vi.mock('../monthly-balances', () => ({ getMonthlyBalances: async () => ({ supplierDebts: [], supplierDebtBalance: 0 }) }));
vi.mock('@/features/keuangan/repositories/expense-correction-cash-repository', () => ({
  loadExpenseCorrectionCash: async () => ({ outflow: [], refunds: [] }),
}));

const storeId = 'store-test';
const now = new Date('2026-12-06T10:00:00+07:00');

function report(month: number) {
  return getMonthlyFinancialReport(storeId, 2026, month, now, { basis: 'keuangan' });
}

describe('ekspor bulanan mengikuti periode Keuangan', () => {
  beforeEach(() => {
    Object.values(db).forEach(model => model.findMany.mockReset().mockResolvedValue([]));
  });

  it('mencatat pembayaran awal berdasarkan tanggal nota pada ringkasan dan rincian pendapatan', async () => {
    const received = new Date('2026-11-07T09:13:25+07:00');
    db.transaction.findMany.mockResolvedValue([{
      id: 'nota', invoiceNumber: 'INV-TEST', invoiceDate: new Date('2026-06-06T09:13:00+07:00'),
      createdAt: received, status: 'COMPLETED', paymentMethod: 'TRANSFER', total: 630_000, amountPaid: 630_000,
      change: 0, transactionCategory: 'ATK', items: [], debtPaymentLogs: [],
      payments: [{ id: 'payment', method: 'TRANSFER', createdAt: received, amount: 630_000 }],
    }]);

    const november = await report(11);
    const june = await report(6);
    expect(buildMonthlyWorkbook(november).Sheets['LAP KEU'].E24.v).toBe(0);
    expect(november.income).toEqual([]);
    expect(buildMonthlyWorkbook(june).Sheets['LAP KEU'].E24.v).toBe(630_000);
    expect(june.income).toEqual([expect.objectContaining({
      reference: 'INV-TEST', date: '2026-06-06', amounts: expect.objectContaining({ ATK: 630_000 }),
    })]);
  });

  it('membagi pengeluaran giro dan kelebihan bayar ke tanggal pengakuan masing-masing', async () => {
    const paidAt = new Date('2026-11-17T00:00:00Z');
    const dueDate = new Date('2026-11-21T00:00:00Z');
    const source = { sourceKind: 'TRANSFER_EXPENSE', paymentId: 'expense', amount: '8936156.00', paidAt: '2026-11-17' };
    const allocation = { sourceKind: source.sourceKind, paymentId: source.paymentId, amount: source.amount, method: 'TRANSFER' };
    const purchase = {
      id: 'purchase', number: 'PB-TEST', storeId, status: 'APPROVED', statusBeforeCancellation: null,
      totalAmount: 8_930_001.24, paymentMethod: 'GIRO', paymentDueDate: dueDate,
      initialTransferAmount: 8_936_156, initialTransferPaidAt: paidAt, supplierNameSnapshot: 'Pemasok',
      payments: [
        { id: 'due-november', method: 'GIRO', amount: 4_947_500, dueDate },
        { id: 'due-december', method: 'GIRO', amount: 3_982_501.24, dueDate: new Date('2026-12-05T00:00:00Z') },
      ],
      supplierPayable: { id: 'payable', storeId, debtDate: paidAt, giroHistoryVerifiedAt: paidAt, payments: [] },
      shoppingRequest: { corrections: [{
        afterSnapshot: { paymentSnapshot: { sources: [source], allocations: [allocation] } },
        allocations: [{ ...allocation, sourceAmount: source.amount, paidAt }],
      }] },
    };
    db.expense.findMany.mockImplementation(async ({ where }) => where.manualTransferAllocations ? [] : [{
      id: 'expense', category: 'SUPPLIES', amount: 8_930_001.24, changeAmount: 0, storeId,
      occurredAt: new Date('2026-11-17T10:00:00+07:00'), createdAt: paidAt,
      description: 'Belanja uji', goodsPurchaseId: purchase.id, goodsPurchase: purchase,
      shoppingRequestId: null, manualPurchasePaymentMethod: null,
    }]);

    const november = await report(11);
    const december = await report(12);
    const workbook = buildMonthlyWorkbook(november);
    expect(workbook.Sheets['LAP KEU'].E26.v).toBe(4_953_654.76);
    expect(workbook.Sheets.NOVEMBER.K25.v).toBe(6_154.76);
    expect(workbook.Sheets.NOVEMBER.K29.v).toBe(4_947_500);
    expect(workbook.Sheets.NOVEMBER.K39.v).toBe(4_953_654.76);
    expect(november.purchasePayments).toEqual([
      expect.objectContaining({ date: '2026-11-17', amount: 6_154.76 }),
      expect.objectContaining({ date: '2026-11-21', paidAt: '2026-11-17', amount: 4_947_500 }),
    ]);
    expect(buildMonthlyWorkbook(december).Sheets['LAP KEU'].E26.v).toBe(3_982_501.24);
    expect(december.purchasePayments).toEqual([expect.objectContaining({ date: '2026-12-05', amount: 3_982_501.24 })]);
  });

  it.each([
    { scenario: 'transfer tercatat pada 18 November', nativeDate: '2026-11-18', effectiveDate: '2026-11-18', novemberExpense: 26_850_000 },
    { scenario: 'transfer baru mengikuti jadwal 1 Desember', nativeDate: '2026-12-01', effectiveDate: '2026-12-01', novemberExpense: 0 },
    { scenario: 'tanggal transfer lama dikoreksi ke 1 Desember', nativeDate: '2026-11-18', effectiveDate: '2026-12-01', novemberExpense: 0 },
  ])('menghitung $scenario dan giro satu kali sesuai tanggalnya', async ({ nativeDate, effectiveDate, novemberExpense }) => {
    const duringDecember = new Date('2026-12-20T10:00:00+07:00');
    const transferAmount = 26_850_000;
    const giroAmount = 5_000_000;
    const totalAmount = transferAmount + giroAmount;
    const debtDate = new Date('2026-11-18');
    const giroDate = '2026-12-16';
    const dueDate = new Date(giroDate);
    const transfer = { sourceKind: 'PAYABLE_PAYMENT', paymentId: 'transfer', amount: '26850000.00', paidAt: effectiveDate };
    const giro = { sourceKind: 'PAYABLE_PAYMENT', paymentId: 'giro', amount: '5000000.00', paidAt: giroDate };
    const allocations = [
      { sourceKind: transfer.sourceKind, paymentId: transfer.paymentId, amount: transfer.amount, method: 'TRANSFER' },
      { sourceKind: giro.sourceKind, paymentId: giro.paymentId, amount: giro.amount, method: 'GIRO' },
    ];
    const purchase = {
      id: 'recorded-purchase', number: 'PB-TERCATAT', storeId, status: 'APPROVED', statusBeforeCancellation: null,
      totalAmount, paymentMethod: 'GIRO', paymentDueDate: dueDate,
      initialTransferAmount: 0, initialTransferPaidAt: null, supplierNameSnapshot: 'Pemasok uji',
      payments: [
        { id: 'transfer-schedule', method: 'TRANSFER', amount: transferAmount, dueDate: null },
        { id: 'giro-schedule', method: 'GIRO', amount: giroAmount, dueDate },
      ],
      supplierPayable: {
        id: 'recorded-payable', storeId, amount: totalAmount, debtDate, dueDate, giroHistoryVerifiedAt: debtDate,
        payments: [
          { id: transfer.paymentId, amount: transferAmount, paidAt: new Date(nativeDate), recordedMethod: 'TRANSFER' },
          { id: giro.paymentId, amount: giroAmount, paidAt: dueDate, recordedMethod: 'GIRO' },
        ],
      },
      shoppingRequest: { corrections: [{
        afterSnapshot: {
          paymentSnapshot: { sources: [transfer, giro], allocations },
          data: { payment: { corrections: nativeDate === effectiveDate ? [] : [transfer] } },
        },
        allocations: [
          { ...allocations[0], sourceAmount: transfer.amount, paidAt: new Date(effectiveDate) },
          { ...allocations[1], sourceAmount: giro.amount, paidAt: dueDate },
        ],
      }] },
    };
    db.expense.findMany.mockImplementation(async ({ where }) => where.manualTransferAllocations ? [] : [{
      id: 'recorded-expense', category: 'SUPPLIES', amount: totalAmount, changeAmount: 0, storeId,
      occurredAt: new Date('2026-11-18T10:00:00+07:00'), createdAt: debtDate,
      description: 'Belanja tercatat', goodsPurchaseId: purchase.id, goodsPurchase: purchase,
      shoppingRequestId: null, manualPurchasePaymentMethod: null,
    }]);

    const [november, december] = await Promise.all([11, 12].map(month =>
      getMonthlyFinancialReport(storeId, 2026, month, duringDecember, { basis: 'keuangan' }),
    ));
    const novemberWorkbook = buildMonthlyWorkbook(november);
    const decemberWorkbook = buildMonthlyWorkbook(december);
    const decemberTransfer = transferAmount - novemberExpense;
    const novemberDebt = totalAmount - novemberExpense;

    expect(novemberWorkbook.Sheets['LAP KEU'].E26.v).toBe(novemberExpense);
    expect(novemberWorkbook.Sheets.NOVEMBER.K26.v).toBe(novemberExpense);
    expect(decemberWorkbook.Sheets['LAP KEU'].E26.v).toBe(decemberTransfer + giroAmount);
    expect(decemberWorkbook.Sheets.DESEMBER.K9.v).toBe(decemberTransfer);
    expect(decemberWorkbook.Sheets.DESEMBER.K24.v).toBe(giroAmount);
    expect(november.supplierDebts).toEqual([expect.objectContaining({ id: 'recorded-payable', amount: novemberDebt })]);
    expect(novemberWorkbook.Sheets['LAP KEU'].D13.v).toBe(novemberDebt);
    expect(december.supplierDebts).toEqual([]);
    expect(decemberWorkbook.Sheets['LAP KEU'].D13.v).toBe(0);

    const recognizedTransfer = expect.objectContaining({
      date: effectiveDate, amount: transferAmount, method: 'TRANSFER', recognitionKind: 'transfer',
    });
    const recognizedGiro = expect.objectContaining({
      date: giroDate, amount: giroAmount, method: 'GIRO', recognitionKind: 'giro_payment', paidAt: giroDate,
    });
    expect(november.purchasePayments).toEqual(novemberExpense ? [recognizedTransfer] : []);
    expect(december.purchasePayments).toEqual(decemberTransfer ? [recognizedTransfer, recognizedGiro] : [recognizedGiro]);
    expect(december.giroPayments).toEqual([recognizedGiro]);
  });
});
