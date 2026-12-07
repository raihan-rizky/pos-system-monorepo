import { netInitialPayments } from '@/features/customer-debt/helpers/net-initial-payments';
import { normalizeExpenseCategoryName } from '@/features/keuangan/helpers/category-meta';
import { isManualExpenseReportCategory, isManualReceiptReportCategory, type ManualExpenseReportCategory, type ManualReceiptReportCategory } from '@/features/keuangan/helpers/manual-report-categories';
import { allocateIncomePaymentItems, incomeClassification, incomeItemClassification, type IncomeItem } from './income-categories';
import type { IncomeGroup, MonthlyExpense, MonthlyFinancialReport, MonthlyGiroPayment, MonthlySupplierDebt } from './monthly-report-types';
import type { buildManualPayableReport } from './manual-payable-report';

export type MonthlyPeriod = { from: string; to: string; start: Date; end: Date };
type Money = unknown;
type Payment = { id: string; method: string; amount: Money; createdAt: Date; paidAt?: Date | null };
export type MonthlyTransactionInput = {
  id: string; invoiceNumber: string | null; invoiceDate: Date; createdAt: Date;
  status: string; paymentMethod: string; total: Money; amountPaid: Money; change: Money;
  offlineSyncMetadata?: unknown;
  transactionCategory?: string | null; printingSubcategory?: string | null; customerName?: string | null;
  printingReceipt?: { subcategory?: string | null } | null;
  customer?: { name: string } | null;
  items: (IncomeItem & { productName: string })[];
  payments: Payment[];
  debtPaymentLogs: { id: string; paymentMethod: string; amount: Money; createdAt: Date }[];
};
export type MonthlyExpenseInput = {
  id: string; occurredAt: Date; category: string; amount: Money; changeAmount: Money;
  description: string | null; deletedAt?: Date | null; customCategory?: { name: string } | null;
  goodsPurchaseId?: string | null; shoppingRequestId?: string | null;
  backdatedPurchaseDueId?: string | null; backdatedPurchasePaymentId?: string | null;
  hasMissingCostSnapshot?: boolean;
  applicantName?: string;
  manualPurchasePaymentMethod?: string | null;
  reportCategory?: ManualExpenseReportCategory | null;
  purchaseAmountMismatch?: boolean;
  ambiguousPurchaseDueDates?: Date[];
  shoppingRequest?: { status: string; number?: string; deletion?: { previousStatus: string } | null } | null;
  goodsPurchase?: { number: string; status: string; statusBeforeCancellation?: string | null; totalAmount?: Money; paymentMethod: string | null; paymentDueDate: Date | null; supplierNameSnapshot: string;
    payments?: { id: string; method: string; amount: Money; dueDate: Date | null }[];
    supplierPayable?: { id: string; debtDate?: Date; giroHistoryVerifiedAt: Date | null; payments: { id: string; amount: Money; paidAt: Date }[] } | null } | null;
};
export type MonthlyManualReceivableInput = {
  id: string; debtDate: Date; dueDate: Date; amount: Money; note: string | null;
  reportCategory?: ManualReceiptReportCategory | null;
  customer: { name: string }; payments: Payment[];
};
export type MonthlyManualIncomeInput = {
  id: string; occurredAt: Date; description: string; amount: Money;
  category: "ATK" | "CETAK" | "SPANDUK" | "PRINT" | "STEMPEL"; deletedAt?: Date | null;
};
export type MonthlyBackdatedPurchaseInput = {
  id: string; purchaseDate: Date; dueDate: Date; reference: string; paymentMethod: string; amount: Money;
  payments: { id: string; amount: Money; paidAt: Date }[];
};

const groups: IncomeGroup[] = ['CETAK', 'PLAT', 'STEMPEL', 'SPANDUK', 'ATK', 'PRINT', 'UNMAPPED'];
const cents = (value: Money) => {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) throw new Error('Nominal laporan tidak valid.');
  return Math.max(0, Math.round(numeric * 100));
};
const dateKey = (value: Date) => new Date(value.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
// Prisma @db.Date values are calendar dates, not payment event timestamps.
const calendarKey = (value: Date) => value.toISOString().slice(0, 10);

export function buildMonthlyPeriod(year: number, month: number, now = new Date()): MonthlyPeriod {
  if (!Number.isInteger(year) || year < 1900 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isFinite(now.getTime())) {
    throw new RangeError('Pilih tahun dan bulan yang valid.');
  }
  const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const today = dateKey(now);
  if (prefix > today.slice(0, 7)) throw new RangeError('Bulan mendatang belum dapat diekspor.');
  const from = `${prefix}-01`;
  const start = new Date(`${from}T00:00:00+07:00`);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const fullEnd = new Date(`${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01T00:00:00+07:00`);
  const end = prefix === today.slice(0, 7) ? new Date(new Date(`${today}T00:00:00+07:00`).getTime() + 86400000) : fullEnd;
  return { from, to: dateKey(new Date(end.getTime() - 1)), start, end };
}

/** Largest-remainder allocation uses integer cents and stable group order. */
export function allocateMonthlyIncome(amount: number, weights: { group: IncomeGroup; amount: number }[]): Record<IncomeGroup, number> {
  const result = Object.fromEntries(groups.map(group => [group, 0])) as Record<IncomeGroup, number>;
  const combined = groups.map(group => ({ group, weight: weights.filter(row => row.group === group).reduce((sum, row) => sum + cents(row.amount), 0) }));
  const totalWeight = combined.reduce((sum, row) => sum + row.weight, 0);
  const total = cents(amount);
  if (totalWeight === 0) { result.UNMAPPED = total / 100; return result; }
  const allocations = combined.map((row, index) => {
    const exact = total * row.weight / totalWeight;
    return { ...row, index, value: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = total - allocations.reduce((sum, row) => sum + row.value, 0);
  for (const row of [...allocations].sort((a,b) => b.remainder - a.remainder || a.index - b.index)) {
    if (remaining-- > 0) row.value += 1;
  }
  for (const row of allocations) result[row.group] = row.value / 100;
  return result;
}

function explicitGroup(value?: string | null): IncomeGroup {
  const normalized = value?.trim().toUpperCase();
  if (normalized === 'PERCETAKAN' || normalized === 'CETAK') return 'CETAK';
  return groups.includes(normalized as IncomeGroup) ? normalized as IncomeGroup : 'UNMAPPED';
}

function transactionWeights(transaction: MonthlyTransactionInput) {
  const fallback = incomeClassification(transaction);
  const hasServiceLine = transaction.items.some(row => Boolean(row.printingServiceId) || (!row.product && Boolean(transaction.printingReceipt)));
  const legacyGroup = (item?: IncomeItem): IncomeGroup => {
    const catalog = item?.product?.catalogSubcategory;
    const classification = item ? incomeItemClassification(transaction, item, hasServiceLine, fallback) : fallback;
    if (catalog && !item?.printingServiceId) return catalog.group === 'ATK' ? 'ATK' : explicitGroup(catalog.name);
    if (classification.category === 'Percetakan') return explicitGroup(transaction.printingSubcategory || transaction.printingReceipt?.subcategory);
    return classification.category === 'ATK' ? 'ATK' : 'UNMAPPED';
  };
  return transaction.items.length ? transaction.items.map(legacyGroup) : [legacyGroup()];
}

function uniquePayments<T extends { id: string }>(payments: T[]): T[] {
  return [...new Map(payments.map(payment => [payment.id, payment])).values()];
}

/** Allocate refunds using the complete ledger before applying historical cutoffs. */
function transactionEvents(transaction: MonthlyTransactionInput) {
  const initial = uniquePayments(transaction.payments).map(payment => transaction.offlineSyncMetadata ? { ...payment, createdAt: transaction.createdAt } : payment);
  const debts = uniquePayments(transaction.debtPaymentLogs).map(payment => ({ ...payment, method: payment.paymentMethod }));
  const retained = Math.min(cents(transaction.total), Math.max(0, cents(transaction.amountPaid) - cents(transaction.change)));
  const debtTotal = debts.reduce((sum, payment) => sum + (payment.method === 'TEMPO' ? 0 : cents(payment.amount)), 0);
  const initialLimit = Math.max(0, retained - debtTotal) / 100;
  const debtLimit = Math.min(debtTotal, retained) / 100;
  const initialLedger = initial.length ? initial : transaction.paymentMethod === 'TEMPO' ? [] : [{ id: `legacy-${transaction.id}`, method: transaction.paymentMethod, amount: initialLimit, createdAt: transaction.createdAt }];
  return [
    ...netInitialPayments(initialLedger, { total: initialLimit, amountPaid: initialLimit }),
    ...netInitialPayments(debts, { total: debtLimit, amountPaid: debtLimit }),
  ];
}

export function buildMonthlyReport(input: {
  year: number; month: number; period: MonthlyPeriod; transactions: MonthlyTransactionInput[];
  expenses: MonthlyExpenseInput[]; manualReceivables: MonthlyManualReceivableInput[];
  manualIncome?: MonthlyManualIncomeInput[];
  backdatedPurchases?: MonthlyBackdatedPurchaseInput[];
  manualPayableReport?: ReturnType<typeof buildManualPayableReport>;
}): MonthlyFinancialReport {
  const { year, month, period } = input;
  const report: MonthlyFinancialReport = {
    year, month, from: period.from, to: period.to, income: [], expenses: [], purchaseExpenses: [], giroPayments: [], cashIncomplete: false, supplierDebtIncomplete: false, receivables: [], inventoryBalance: null, supplierDebtBalance: null,
    warnings: ['Laporan menggunakan basis kas; hasil merupakan selisih penerimaan dan pengeluaran, bukan laba akrual lengkap.', 'Persediaan akhir dan hutang pemasok: Belum tersedia dari sistem.', 'Riwayat memakai ledger yang tersedia; pengembalian dana atau perubahan nominal tanpa riwayat tidak dapat direkonstruksi.'],
  };
  const inPeriod = (date: Date) => date >= period.start && date < period.end;
  for (const transaction of input.transactions) {
    if (!['COMPLETED', 'DP'].includes(transaction.status)) continue;
    const events = transactionEvents(transaction);
    const reference = transaction.invoiceNumber || transaction.id;
    const description = transaction.items.map(item => item.productName).join(', ') || 'Penerimaan transaksi';
    for (const event of allocateIncomePaymentItems(events, transaction)) {
      if (!inPeriod(event.createdAt)) continue;
      const itemGroups = transactionWeights(transaction);
      const amounts = Object.fromEntries(groups.map(group => [group, 0])) as Record<IncomeGroup, number>;
      const details = new Map<string, { category: string; subcategory: string; amount: number }>();
      for (const part of event.allocations) {
        const group = itemGroups[part.itemIndex ?? 0] ?? 'UNMAPPED';
        amounts[group] = (Math.round(amounts[group] * 100) + Math.round(part.amount * 100)) / 100;
        const { category, subcategory } = part;
        const key = JSON.stringify([category, subcategory]);
        const previous = details.get(key);
        details.set(key, { category, subcategory, amount: (Math.round((previous?.amount ?? 0) * 100) + Math.round(part.amount * 100)) / 100 });
      }
      report.income.push({ id: `${transaction.id}:${event.id}`, date: dateKey(event.createdAt), reference, description, amounts, breakdown: [...details.values()] });
    }
    if (transaction.invoiceDate < period.end) {
      const paid = events.filter(event => event.createdAt < period.end).reduce((sum, event) => sum + cents(event.amount), 0);
      const outstanding = Math.max(0, cents(transaction.total) - paid) / 100;
      if (outstanding > 0) report.receivables.push({ id: transaction.id, date: dateKey(transaction.invoiceDate), dueDate: null, reference, description, customer: transaction.customerName || transaction.customer?.name || 'Tanpa nama pelanggan', amount: outstanding });
    }
  }
  for (const row of uniquePayments(input.manualIncome ?? [])) {
    if (row.deletedAt || !inPeriod(row.occurredAt)) continue;
    report.income.push({
      id: `manual-income:${row.id}`, date: dateKey(row.occurredAt),
      reference: `Pemasukan manual ${row.id}`, description: row.description,
      amounts: allocateMonthlyIncome(cents(row.amount) / 100, [{ group: row.category, amount: 1 }]),
      breakdown: [{ ...(row.category === 'ATK' ? { category: 'ATK', subcategory: 'Pemasukan manual' } : incomeClassification({ transactionCategory: 'PERCETAKAN', printingSubcategory: row.category, items: [] })), amount: cents(row.amount) / 100 }],
    });
  }
  for (const receivable of input.manualReceivables) {
    const payments = uniquePayments(receivable.payments).map(payment => ({ ...payment, createdAt: payment.paidAt ?? payment.createdAt }));
    const events = netInitialPayments(payments, { total: receivable.amount, amountPaid: payments.reduce((sum, payment) => sum + (payment.method === 'TEMPO' ? 0 : cents(payment.amount)), 0) / 100 });
    const reference = `Piutang manual ${receivable.id}`;
    const description = receivable.note || 'Penerimaan piutang manual';
    const category = isManualReceiptReportCategory(receivable.reportCategory) ? receivable.reportCategory : null;
    for (const event of events) {
      if (event.amount <= 0 || !inPeriod(event.createdAt)) continue;
      const classification = category === 'ATK' ? { category: 'ATK', subcategory: 'Piutang manual' }
        : category ? incomeClassification({ transactionCategory: 'PERCETAKAN', printingSubcategory: category, items: [] })
          : { category: 'Belum ditentukan', subcategory: 'Belum ditentukan' };
      report.income.push({ id: `manual:${receivable.id}:${event.id}`, date: dateKey(event.createdAt), reference, description,
        amounts: allocateMonthlyIncome(event.amount, category ? [{ group: category, amount: 1 }] : []),
        breakdown: [{ ...classification, amount: event.amount }] });
    }
    if (calendarKey(receivable.debtDate) <= period.to) {
      const paid = events.filter(event => event.createdAt < period.end).reduce((sum, event) => sum + cents(event.amount), 0);
      const outstanding = Math.max(0, cents(receivable.amount) - paid) / 100;
      if (outstanding > 0) report.receivables.push({ id: `manual:${receivable.id}`, date: calendarKey(receivable.debtDate), dueDate: calendarKey(receivable.dueDate), reference, description, customer: receivable.customer.name, amount: outstanding });
    }
  }
  const purchases: MonthlyExpense[] = [];
  const giroPayments: MonthlyGiroPayment[] = [];
  const backdatedDebts: MonthlySupplierDebt[] = [];
  const manualTransferSegments = new Map(input.manualPayableReport?.transfers.map(transfer => [transfer.id, transfer.segments]) ?? []);
  for (const expense of [...new Map(input.expenses.map(row => [row.id, row])).values()]) {
    if (expense.backdatedPurchaseDueId || expense.backdatedPurchasePaymentId) continue;
    if (expense.deletedAt ||
      (expense.goodsPurchase && expense.goodsPurchase.status !== 'APPROVED' && !(expense.goodsPurchase.status === 'CANCELLED' && expense.goodsPurchase.statusBeforeCancellation === 'APPROVED')) ||
      (expense.shoppingRequest && expense.shoppingRequest.status !== 'APPROVED' && !(expense.shoppingRequest.status === 'CANCELLED' && expense.shoppingRequest.deletion?.previousStatus === 'APPROVED'))) continue;
    const purchase = expense.goodsPurchase;
    const automatic = Boolean(expense.goodsPurchaseId || expense.shoppingRequestId || purchase || expense.shoppingRequest);
    const receiptDate = dateKey(expense.occurredAt);
    const payable = purchase?.supplierPayable;
    const verifiedDebtDate = payable?.giroHistoryVerifiedAt && payable.debtDate ? calendarKey(payable.debtDate) : null;
    const obligationDate = verifiedDebtDate && verifiedDebtDate < receiptDate ? verifiedDebtDate : receiptDate;
    const obligationInScope = obligationDate <= period.to;
    const ambiguousDueInMonth = expense.ambiguousPurchaseDueDates?.some(date => calendarKey(date).slice(0, 7) === period.from.slice(0, 7));
    if (!obligationInScope && ambiguousDueInMonth && !report.warnings.some(warning => warning.includes('jadwal belanja lama'))) report.warnings.push('Sebagian jadwal belanja lama tidak dapat dipastikan karena hubungan pembelian ambigu.');
    const salaryWeekly = normalizeExpenseCategoryName(expense.customCategory?.name ?? '').replace(/\s*\/\s*/gu, '/') === 'gaji/mingguan';
    const row: MonthlyExpense = { id: expense.id, date: dateKey(expense.occurredAt), description: expense.description || 'Pengeluaran', categoryName: expense.customCategory?.name ?? null, amount: Math.max(0, cents(expense.amount) - cents(expense.changeAmount)) / 100, group: salaryWeekly ? 'SALARY' : 'OTHER' };
    const manualTransfer = expense.manualPurchasePaymentMethod === 'TRANSFER';
    if (!automatic && !manualTransfer) {
      if (inPeriod(expense.occurredAt)) {
        if (expense.hasMissingCostSnapshot && !report.warnings.some(warning => warning.includes('snapshot biaya'))) report.warnings.push('Sebagian pengeluaran belum memiliki snapshot biaya lengkap; total pengeluaran dapat belum lengkap.');
        report.expenses.push(row);
      }
      continue;
    }
    if (manualTransfer && !automatic) {
      if (isManualExpenseReportCategory(expense.reportCategory)) row.group = expense.reportCategory;
      row.purchase = {
        reference: `Belanja manual ${expense.id}`,
        method: 'TRANSFER',
        dueDate: null,
        supplier: expense.applicantName || 'Tanpa nama penerima',
        manualTransfer: true,
        manualTransferDescription: expense.description?.trim() || 'Belanja manual',
      };
      if (inPeriod(expense.occurredAt)) {
        const segments = manualTransferSegments.get(expense.id);
        if (segments) {
          if (segments.reduce((sum, segment) => sum + segment.amountCents, 0) !== Math.round(row.amount * 100)) throw new Error('Alokasi transfer tidak sesuai dengan jumlah belanja.');
          segments.forEach((segment, index) => purchases.push({ ...row, id: `${row.id}:allocation:${String(index).padStart(4, '0')}`, amount: segment.amountCents / 100, group: segment.category ?? 'OTHER' }));
        } else purchases.push(row);
      }
      continue;
    }

    row.purchase = { reference: purchase?.number || expense.shoppingRequest?.number || expense.id, method: purchase?.paymentMethod || null, dueDate: purchase?.paymentDueDate ? calendarKey(purchase.paymentDueDate) : null, supplier: purchase?.supplierNameSnapshot || 'Pemasok belum tersedia' };
    if (expense.purchaseAmountMismatch) {
      if (obligationInScope) {
        report.cashIncomplete = true;
        report.supplierDebtIncomplete = true;
      }
      if (!report.warnings.some(warning => warning.includes('nominal belanja'))) report.warnings.push('Sebagian nominal belanja tidak cocok dengan pembelian; periksa jadwal belanja.');
    }
    const monthPrefix = period.from.slice(0, 7);
    const children = uniquePayments(purchase?.payments ?? []);
    const schedule = children.length ? children : [{ id: 'legacy', method: row.purchase.method, amount: purchase?.totalAmount ?? row.amount, dueDate: purchase?.paymentDueDate ?? null }];
    for (const payment of schedule.filter(payment => payment.method === 'GIRO')) {
      const dueDate = payment.dueDate ? calendarKey(payment.dueDate) : null;
      const scheduledRow = { ...row, id: children.length ? `${row.id}:${payment.id}` : row.id, amount: cents(payment.amount) / 100,
        purchase: { ...row.purchase, method: 'GIRO', dueDate } };
      if (dueDate?.startsWith(monthPrefix)) purchases.push({ ...scheduledRow, date: dueDate });
      if (!dueDate && inPeriod(expense.occurredAt)) {
        purchases.push(scheduledRow);
        report.warnings.push(`Jatuh tempo giro ${row.purchase.reference} belum tersedia.`);
      }
    }
    const transfers = schedule.filter(payment => payment.method === 'TRANSFER');
    if (transfers.length && inPeriod(expense.occurredAt)) {
      purchases.push({ ...row, id: children.length ? `${row.id}:transfer` : row.id,
        amount: children.length ? transfers.reduce((sum, payment) => sum + cents(payment.amount), 0) / 100 : row.amount,
        purchase: { ...row.purchase, method: 'TRANSFER', dueDate: null } });
    }
    // The payable ledger records aggregate repayments, independently of planned giro rows.
    if (schedule.some(payment => payment.method === 'GIRO') && obligationInScope) {
      if (!payable?.giroHistoryVerifiedAt || expense.purchaseAmountMismatch) {
        report.cashIncomplete = true;
        report.supplierDebtIncomplete = true;
        if (!report.warnings.some(warning => warning.includes('riwayat giro'))) report.warnings.push('Sebagian riwayat giro belum diperiksa; kas dan hutang belum lengkap.');
      } else {
        for (const payment of uniquePayments(payable.payments)) {
          const date = calendarKey(payment.paidAt);
          if (date >= obligationDate && date >= period.from && date <= period.to) giroPayments.push({ id: payment.id, date, amount: cents(payment.amount) / 100, reference: row.purchase.reference, supplier: row.purchase.supplier, group: row.group });
        }
      }
    }
    if (schedule.some(payment => payment.method !== 'GIRO' && payment.method !== 'TRANSFER')) {
      if (inPeriod(expense.occurredAt)) purchases.push(row);
      if (obligationInScope) {
        report.cashIncomplete = true;
        report.supplierDebtIncomplete = true;
        if (!report.warnings.some(warning => warning.includes('metode belanja'))) report.warnings.push('Sebagian metode belanja lama belum diketahui; kas dan hutang belum lengkap.');
      }
    }
    if (expense.hasMissingCostSnapshot && inPeriod(expense.occurredAt) && !report.warnings.some(warning => warning.includes('snapshot biaya'))) report.warnings.push('Sebagian pengeluaran belum memiliki snapshot biaya lengkap; total pengeluaran dapat belum lengkap.');
  }
  for (const purchase of input.backdatedPurchases ?? []) {
    const validDates = Number.isFinite(purchase.purchaseDate.getTime()) && Number.isFinite(purchase.dueDate.getTime());
    const purchaseDate = validDates ? calendarKey(purchase.purchaseDate) : '';
    const dueDate = validDates ? calendarKey(purchase.dueDate) : '';
    if (validDates && purchaseDate > period.to) continue;
    const amount = Number(purchase.amount);
    const validAmount = Number.isFinite(amount) && amount > 0 && Number.isSafeInteger(Math.round(amount * 100));
    const supplier = 'Pemasok belum tersedia';
    const id = `backdated:${purchase.id}`;
    const row: MonthlyExpense = { id, date: dueDate, description: `Belanja terdahulu ${purchase.reference}`, amount: validAmount ? cents(amount) / 100 : 0, group: 'OTHER',
      purchase: { reference: purchase.reference, method: purchase.paymentMethod, dueDate, supplier } };
    if (validDates && validAmount && purchase.paymentMethod === 'GIRO' && dueDate.startsWith(period.from.slice(0, 7))) purchases.push(row);
    const payments = uniquePayments(purchase.payments);
    const paymentDatesValid = payments.every(payment => Number.isFinite(payment.paidAt.getTime()));
    const asOf = paymentDatesValid ? payments.filter(payment => calendarKey(payment.paidAt) <= period.to) : [];
    const paid = asOf.reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), 0);
    const validHistory = validDates && dueDate >= purchaseDate && validAmount && ['GIRO', 'TRANSFER'].includes(purchase.paymentMethod) && paymentDatesValid
      && asOf.every(payment => payment.id && calendarKey(payment.paidAt) >= purchaseDate && Number.isFinite(Number(payment.amount)) && Number(payment.amount) > 0)
      && Number.isSafeInteger(paid) && paid <= cents(amount);
    if (!validHistory) {
      report.cashIncomplete = true;
      report.supplierDebtIncomplete = true;
      if (!report.warnings.some(warning => warning.includes('riwayat belanja terdahulu'))) report.warnings.push('Sebagian riwayat belanja terdahulu tidak sesuai; kas dan hutang belum lengkap.');
      continue;
    }
    for (const payment of asOf) {
      const date = calendarKey(payment.paidAt);
      if (date < period.from) continue;
      if (purchase.paymentMethod === 'GIRO') giroPayments.push({ id: `${id}:${payment.id}`, date, amount: cents(payment.amount) / 100, reference: purchase.reference, supplier, group: 'OTHER' });
      else purchases.push({ ...row, id: `${id}:${payment.id}`, date, amount: cents(payment.amount) / 100 });
    }
    const remaining = cents(amount) - paid;
    if (remaining > 0) backdatedDebts.push({ id, date: purchaseDate, dueDate, supplier, note: `Belanja terdahulu ${purchase.reference}`, amount: remaining / 100 });
  }
  for (const payment of input.manualPayableReport?.payments ?? []) {
    report.expenses.push({ id: `manual-payable:${payment.payableId}:${payment.id}`, date: payment.date,
      description: `Pembayaran hutang ${payment.supplierName}`, amount: payment.amountCents / 100, group: payment.category ?? 'OTHER' });
  }
  if (input.manualPayableReport?.payments.some(payment => payment.category === null)) report.warnings.push('Sebagian pembayaran hutang belum memiliki kategori laporan; nilainya tetap masuk total.');
  report.supplierDebts = backdatedDebts;
  report.purchaseExpenses = purchases.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  report.giroPayments = giroPayments.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  if (report.income.some(row => row.amounts.UNMAPPED > 0)) report.warnings.push('Sebagian penerimaan perlu pemetaan kategori, termasuk piutang manual; nilainya tetap masuk total.');
  if (purchases.some(purchase => purchase.group === 'OTHER')) report.warnings.push('Kategori belanja tanpa snapshot terverifikasi ditampilkan sebagai Lain-lain.');
  report.income.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  report.expenses.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  report.receivables.sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return report;
}
