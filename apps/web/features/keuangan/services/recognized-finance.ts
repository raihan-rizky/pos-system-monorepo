import { db, type Prisma } from "@pos/db";
import { recognizePurchaseExpenses, type PurchaseExpensePayment, type PurchaseExpenseSchedule, type RecognizedPurchaseExpense } from "../helpers/purchase-expense-recognition";
import { giroDuePaymentId } from "./giro-due-plan";
import type { ExpensePaymentSource } from "../helpers/expense-correction-contract";
import { loadExpenseCorrectionCash } from "../repositories/expense-correction-cash-repository";
import { buildKeuanganMonthRange, type ExpenseCategoryKey } from "../helpers/keuangan-core";
import { readCorrectionPaymentSnapshot } from "@/features/suppliers/shopping-requests/repositories/shopping-request-correction-payment-snapshot";
import { loadManualPayablePeriod } from "@/features/financial-report/services/manual-payable-period";
import type { ManualExpenseReportCategory } from "../helpers/manual-report-categories";

type Money = string | number | { toString(): string };
type PaymentMethod = "TRANSFER" | "GIRO";
type Purchase = {
  id: string; storeId: string; number: string; status: string; statusBeforeCancellation: string | null;
  totalAmount: Money; paymentMethod: PaymentMethod | null; paymentDueDate: Date | null;
  initialTransferAmount: Money | null; initialTransferPaidAt: Date | null; supplierNameSnapshot: string;
  payments: Array<{ id: string; method: PaymentMethod; amount: Money; dueDate: Date | null }>;
  supplierPayable: { storeId: string; giroHistoryVerifiedAt: Date | null; payments: Array<{ id: string; amount: Money; paidAt: Date; origin?: string; recordedMethod?: PaymentMethod | null }>; creditApplications?: Array<{ id: string; amount: Money; appliedAt: Date }> } | null;
  shoppingRequest: { corrections: Array<{ afterSnapshot: unknown; allocations: Array<{
    sourceKind: string; paymentId: string; method: string; amount: Money; sourceAmount: Money; paidAt: Date;
  }> }> };
};
type Expense = {
  id: string; storeId: string; applicantName: string; category: ExpenseCategoryKey; customCategoryId: string | null;
  description: string | null; amount: Money; changeAmount: Money; occurredAt: Date; createdAt: Date; updatedAt?: Date;
  reportCategory?: ManualExpenseReportCategory | null;
  transactionId: string | null; attachmentUrl: string | null; hasMissingCostSnapshot: boolean;
  manualPurchasePaymentMethod: string | null; goodsPurchaseId: string | null; shoppingRequestId: string | null;
  recordedBy: { id: string; name: string }; goodsPurchase: Purchase | null;
  shoppingRequest: { id: string; number: string; goodsPurchases: Purchase[] } | null;
};
type BackdatedPurchase = {
  id: string; storeId: string; purchaseDate: Date; dueDate: Date; reference: string; amount: Money;
  paymentMethod: PaymentMethod; createdById: string; createdByName: string | null; createdAt: Date;
  payments: Array<{ id: string; amount: Money; paidAt: Date }>;
};
type SourcePayment = PurchaseExpensePayment & { paymentSource: ExpensePaymentSource };
type ActualCashSource = { id: string; label: string; date: string; value: number; invoiceId?: string };

export type RecognizedExpenseRow = {
  id: string; applicantName: string; category: ExpenseCategoryKey; description: string | null;
  amount: number; changeAmount: number; netAmount: number; occurredAt: string; createdAt: string; updatedAt: string;
  reportCategory?: ManualExpenseReportCategory | null;
  reportCategories?: ExpenseCategoryKey[];
  reportCategoryAmounts?: Partial<Record<ExpenseCategoryKey, number>>;
  transactionId: string | null; attachmentUrl: string | null; hasMissingCostSnapshot: boolean;
  recordedBy: { id: string; name: string };
  source: { type: "MANUAL" | "MANUAL_TRANSFER_PURCHASE" | "MANUAL_PAYABLE" | "CANCELLED_PURCHASE_PAYMENT" }
    | { type: "GOODS_PURCHASE" | "BACKDATED_PURCHASE"; id: string; number: string }
    | { type: "SHOPPING_REQUEST"; id: string; number: string; goodsPurchaseId: string };
  recognitionKind: "manual" | "transfer" | "giro_payment" | "giro_due" | "overpayment" | "manual_payable" | "correctionOutflow";
  paymentSource?: ExpensePaymentSource;
  paidAt?: string;
  paidMethod?: PurchaseExpensePayment["method"];
  allocation?: { scheduleId: string; dueDate: string | null; source: "stored" | "automatic" | null };
};

export type RecognizedExpenses = {
  monthlyTotal: number | null; incomplete: boolean; entryCount: number;
  rows: RecognizedExpenseRow[];
  daily: Array<{ date: string; total: number; byCategory: Partial<Record<ExpenseCategoryKey, number>> }>;
  byCategory: Array<{ category: ExpenseCategoryKey; total: number }>;
  components: { manual: number; transfer: number; giroPayment: number; giroDue: number; overpayment: number; manualPayable: number };
  correctionOutflow?: number;
  actualCash?: {
    daily: Array<{ date: string; total: number }>;
    sources?: ActualCashSource[];
    refunds: Array<{ date: string; total: number }>;
    incomplete: boolean;
    unconfirmedDates: string[];
  };
};

function cents(value: Money): number {
  const text = value.toString();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error("Nominal pengeluaran tidak valid.");
  const [whole, decimal = ""] = text.split(".");
  const amount = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw new Error("Nominal pengeluaran terlalu besar.");
  return amount;
}

function jakartaDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function calendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function activePurchase(purchase: Purchase): boolean {
  return purchase.status === "APPROVED" || (purchase.status === "CANCELLED" && purchase.statusBeforeCancellation === "APPROVED");
}

function correctedPurchasePayments(purchase: Purchase, expense: Expense): SourcePayment[] {
  const correction = purchase.shoppingRequest.corrections[0];
  const snapshot = readCorrectionPaymentSnapshot(correction.afterSnapshot);
  const key = (source: { sourceKind: string; paymentId: string }) => JSON.stringify([source.sourceKind, source.paymentId]);
  const sources = new Map(snapshot.sources.map(source => [key(source), source]));
  const allocations = new Map(snapshot.allocations.map(row => [JSON.stringify([key(row), row.method]), row]));
  const stored = new Set<string>();
  if (correction.allocations.length !== snapshot.allocations.length) throw new Error("Alokasi pembayaran koreksi tidak lengkap.");
  for (const row of correction.allocations) {
    const pair = JSON.stringify([key(row), row.method]);
    const source = sources.get(key(row));
    const allocation = allocations.get(pair);
    if (stored.has(pair) || !source || !allocation || cents(row.amount) !== cents(allocation.amount) ||
      cents(row.sourceAmount) !== cents(source.amount) || calendarDate(row.paidAt) !== source.paidAt) throw new Error("Alokasi pembayaran koreksi tidak sesuai.");
    stored.add(pair);
  }
  const payablePayments = new Map((purchase.supplierPayable?.payments ?? []).map(payment => [payment.id, payment]));
  const hasExplicitCorrection = (source: { sourceKind: string; paymentId: string; amount: string; paidAt: string }) => {
    for (const entry of purchase.shoppingRequest.corrections) {
      const snapshot = entry.afterSnapshot;
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
      const data = "data" in snapshot ? snapshot.data : null;
      const payment = data && typeof data === "object" && !Array.isArray(data) && "payment" in data ? data.payment : null;
      const corrections = payment && typeof payment === "object" && !Array.isArray(payment) && "corrections" in payment ? payment.corrections : null;
      if (!Array.isArray(corrections)) continue;
      const match = corrections.find((row: unknown) => row && typeof row === "object" &&
        "sourceKind" in row && "paymentId" in row && row.sourceKind === source.sourceKind && row.paymentId === source.paymentId);
      if (match) return "amount" in match && "paidAt" in match &&
        (typeof match.amount === "string" || typeof match.amount === "number") && typeof match.paidAt === "string" &&
        cents(match.amount) === cents(source.amount) && match.paidAt === source.paidAt;
    }
    return false;
  };
  for (const source of snapshot.sources) {
    const actual = payablePayments.get(source.paymentId);
    if ((source.sourceKind === "TRANSFER_EXPENSE" && (source.paymentId !== expense.id ||
      (purchase.initialTransferAmount !== null && (cents(purchase.initialTransferAmount) !== cents(source.amount) ||
        !purchase.initialTransferPaidAt || calendarDate(purchase.initialTransferPaidAt) !== source.paidAt) && !hasExplicitCorrection(source)))) ||
      (source.sourceKind === "PAYABLE_PAYMENT" && (!actual || ((cents(actual.amount) !== cents(source.amount) || calendarDate(actual.paidAt) !== source.paidAt) && !hasExplicitCorrection(source))))) {
      throw new Error("Sumber pembayaran koreksi tidak sesuai.");
    }
  }
  const result: SourcePayment[] = snapshot.allocations.map(allocation => ({
    id: JSON.stringify([allocation.sourceKind, allocation.paymentId, allocation.method]), method: allocation.method,
    sourceMethod: allocation.sourceKind === "TRANSFER_EXPENSE"
      ? "TRANSFER"
      : payablePayments.get(allocation.paymentId)?.recordedMethod ?? "GIRO",
    recognizeOnPaidDate: allocation.sourceKind === "PAYABLE_PAYMENT" && Boolean(payablePayments.get(allocation.paymentId)?.recordedMethod),
    amountCents: cents(allocation.amount), paidAt: sources.get(key(allocation))!.paidAt,
    paymentSource: allocation.sourceKind === "TRANSFER_EXPENSE"
      ? { kind: "GOODS_INITIAL_TRANSFER", id: purchase.id }
      : { kind: "SUPPLIER_PAYABLE_PAYMENT", id: allocation.paymentId },
  }));
  if (purchase.initialTransferAmount !== null && cents(purchase.initialTransferAmount) > 0 &&
    !sources.has(key({ sourceKind: "TRANSFER_EXPENSE", paymentId: expense.id }))) {
    if (!purchase.initialTransferPaidAt) throw new Error("Tanggal transfer belum tersedia.");
    result.push({ id: `transfer:${expense.id}`, method: "TRANSFER", amountCents: cents(purchase.initialTransferAmount),
      paidAt: calendarDate(purchase.initialTransferPaidAt), paymentSource: { kind: "GOODS_INITIAL_TRANSFER", id: purchase.id } });
  }
  for (const payment of payablePayments.values()) {
    if (!sources.has(key({ sourceKind: "PAYABLE_PAYMENT", paymentId: payment.id }))) {
      result.push({ id: payment.id, method: "GIRO", amountCents: cents(payment.amount), paidAt: calendarDate(payment.paidAt),
        paymentSource: { kind: "SUPPLIER_PAYABLE_PAYMENT", id: payment.id } });
    }
  }
  return result.filter(payment => payment.amountCents > 0);
}

export function buildRecognizedExpenses(input: {
  storeId: string; month: string; now: Date; expenses: Expense[]; backdatedPurchases: BackdatedPurchase[];
  manualPayables?: Awaited<ReturnType<typeof loadManualPayablePeriod>>;
  correctionCash?: Awaited<ReturnType<typeof loadExpenseCorrectionCash>>;
  includeActualCash?: boolean;
  includeActualCashSources?: boolean;
}): RecognizedExpenses {
  if (!input.storeId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) throw new Error("Toko atau bulan tidak valid.");
  const asOf = jakartaDate(input.now);
  const rows: RecognizedExpenseRow[] = [];
  let incomplete = false;
  const actualCash = input.includeActualCash ? {
    amountByDate: new Map<string, number>(), unconfirmedDates: new Set<string>(),
    sources: input.includeActualCashSources ? [] as ActualCashSource[] : undefined,
  } : undefined;
  function addCash(date: string, amountCents: number, source: Omit<ActualCashSource, "date" | "value">, confirmed = true) {
    if (!actualCash || !date.startsWith(input.month) || date > asOf || amountCents === 0) return;
    if (!confirmed) {
      actualCash.unconfirmedDates.add(date);
      return;
    }
    actualCash.amountByDate.set(date, (actualCash.amountByDate.get(date) ?? 0) + amountCents);
    actualCash.sources?.push({ ...source, date, value: amountCents / 100 });
  }

  for (const expense of input.expenses) {
    if (expense.storeId !== input.storeId) continue;
    try {
    const category: ExpenseCategoryKey = expense.customCategoryId ? `custom:${expense.customCategoryId}` : expense.category;
    const base = {
      applicantName: expense.applicantName, category, description: expense.description,
      createdAt: expense.createdAt.toISOString(), updatedAt: (expense.updatedAt ?? expense.createdAt).toISOString(),
      reportCategory: expense.reportCategory ?? null, transactionId: expense.transactionId, attachmentUrl: expense.attachmentUrl,
      hasMissingCostSnapshot: expense.hasMissingCostSnapshot, recordedBy: expense.recordedBy,
    };
    const originalDate = jakartaDate(expense.occurredAt);
    if (!expense.goodsPurchaseId && !expense.shoppingRequestId) {
      if (!originalDate.startsWith(input.month) || originalDate > asOf) continue;
      const amount = cents(expense.amount);
      const change = cents(expense.changeAmount);
      if (change > amount) { incomplete = true; continue; }
      const transfer = expense.manualPurchasePaymentMethod === "TRANSFER";
      rows.push({ ...base, id: expense.id, amount: amount / 100, changeAmount: change / 100, netAmount: (amount - change) / 100,
        occurredAt: expense.occurredAt.toISOString(), source: { type: transfer ? "MANUAL_TRANSFER_PURCHASE" : "MANUAL" },
        recognitionKind: transfer ? "transfer" : "manual" });
      addCash(originalDate, amount - change, {
        id: expense.id, label: transfer ? "Transfer pembelian manual" : "Pengeluaran manual",
        ...(expense.transactionId && { invoiceId: expense.transactionId }),
      });
      continue;
    }

    const candidates = expense.shoppingRequest?.goodsPurchases?.filter(item => item.storeId === input.storeId && activePurchase(item)) ?? [];
    const candidate = candidates.length === 1 && cents(candidates[0].totalAmount) === cents(expense.amount) - cents(expense.changeAmount) ? candidates[0] : null;
    const purchase = expense.goodsPurchaseId ? expense.goodsPurchase : candidate;
    if (!purchase || purchase.storeId !== input.storeId || !activePurchase(purchase) ||
      (purchase.supplierPayable && purchase.supplierPayable.storeId !== input.storeId) ||
      cents(purchase.totalAmount) !== cents(expense.amount) - cents(expense.changeAmount)) {
      incomplete = true;
      continue;
    }
    const schedule: PurchaseExpenseSchedule[] = purchase.payments.length
      ? purchase.payments.map(row => ({ id: row.id, method: row.method, amountCents: cents(row.amount), dueDate: row.dueDate ? calendarDate(row.dueDate) : null }))
      : purchase.paymentMethod ? [{ id: "legacy", method: purchase.paymentMethod, amountCents: cents(purchase.totalAmount), dueDate: purchase.paymentDueDate ? calendarDate(purchase.paymentDueDate) : null }] : [];
    const hasRecordedPayments = purchase.shoppingRequest.corrections.length > 0 &&
      purchase.supplierPayable?.payments.some(payment => payment.recordedMethod);
    if (schedule.length
      ? schedule.reduce((sum, item) => sum + item.amountCents, 0) !== cents(purchase.totalAmount)
      : !hasRecordedPayments) {
      incomplete = true;
      continue;
    }
    const transferCents = purchase.initialTransferAmount === null
      ? schedule.filter(row => row.method === "TRANSFER").reduce((sum, row) => sum + row.amountCents, 0)
      : cents(purchase.initialTransferAmount);
    let payments: SourcePayment[] = [];
    try {
      if (purchase.shoppingRequest.corrections.length) {
        payments = correctedPurchasePayments(purchase, expense);
      } else {
        if (transferCents > 0) payments.push({ id: `transfer:${expense.id}`, method: "TRANSFER", amountCents: transferCents,
          paidAt: purchase.initialTransferPaidAt ? calendarDate(purchase.initialTransferPaidAt) : originalDate,
          paymentSource: { kind: "GOODS_INITIAL_TRANSFER", id: purchase.id } });
        if (purchase.supplierPayable?.storeId === input.storeId) {
          payments.push(...purchase.supplierPayable.payments.map((row): SourcePayment => ({
            id: row.id, method: "GIRO", amountCents: cents(row.amount), paidAt: calendarDate(row.paidAt),
            paymentSource: { kind: "SUPPLIER_PAYABLE_PAYMENT", id: row.id },
          })));
        }
      }
    } catch {
      incomplete = true;
      continue;
    }
    const credits: PurchaseExpensePayment[] = (purchase.supplierPayable?.creditApplications ?? []).map(credit => ({
      id: `credit:${credit.id}`, amountCents: cents(credit.amount), paidAt: jakartaDate(credit.appliedAt),
      method: "GIRO", nonCash: true,
    }));
    const dueScheduleByPayment = new Map(schedule.flatMap(row => row.method === "GIRO" && row.dueDate
      ? [[giroDuePaymentId(purchase.id, row.id, row.dueDate), row.id] as const] : []));
    const allocations = payments.flatMap(payment => {
      const scheduleId = payment.paymentSource.kind === "SUPPLIER_PAYABLE_PAYMENT" && payment.method === "GIRO"
        ? dueScheduleByPayment.get(payment.paymentSource.id) : undefined;
      return scheduleId ? [{ paymentId: payment.id, scheduleId, amountCents: payment.amountCents }] : [];
    });
    const historyVerified = (!purchase.supplierPayable || Boolean(purchase.supplierPayable.giroHistoryVerifiedAt)) &&
      (!schedule.some(row => row.method === "GIRO") || Boolean(purchase.supplierPayable?.storeId === input.storeId));
    const projected = schedule.length
      ? recognizePurchaseExpenses({ asOf, schedule, payments: [...payments, ...credits], allocations, historyVerified })
      : {
          incomplete: !historyVerified,
          rows: payments.filter(payment => payment.paidAt <= asOf).map((payment): RecognizedPurchaseExpense => ({
            kind: payment.method === "GIRO" ? "giro_payment" : "transfer",
            date: payment.paidAt, paidAt: payment.paidAt, paidMethod: payment.sourceMethod ?? payment.method,
            amountCents: payment.amountCents, paymentId: payment.id,
          })),
        };
    if (projected.incomplete) {
      incomplete = true;
      continue;
    }
    if (actualCash) {
      // Recognized giro rows follow scheduled due dates. The cash projection follows each original payment instead.
      const automaticPayments = new Set(purchase.supplierPayable?.payments.filter(payment => payment.origin === "AUTO").map(payment => payment.id));
      for (const payment of payments) {
        const confirmed = payment.paymentSource.kind !== "SUPPLIER_PAYABLE_PAYMENT" || !automaticPayments.has(payment.paymentSource.id);
        addCash(payment.paidAt, payment.amountCents, { id: payment.id, label: `Pembayaran ${purchase.number}` }, confirmed);
      }
    }
    const source: RecognizedExpenseRow["source"] = !expense.goodsPurchaseId && expense.shoppingRequest
      ? { type: "SHOPPING_REQUEST", id: expense.shoppingRequest.id, number: expense.shoppingRequest.number, goodsPurchaseId: purchase.id }
      : { type: "GOODS_PURCHASE", id: purchase.id, number: purchase.number };
    const paymentSources = new Map(payments.map(payment => [payment.id, payment.paymentSource]));
    for (const entry of projected.rows) {
      if (!entry.date.startsWith(input.month)) continue;
      const paymentSource = entry.paymentId ? paymentSources.get(entry.paymentId) : undefined;
      rows.push({ ...base, id: JSON.stringify([expense.id, entry.kind, entry.scheduleId ?? null, entry.paymentId ?? null]),
        amount: entry.amountCents / 100, changeAmount: 0, netAmount: entry.amountCents / 100,
        occurredAt: new Date(`${entry.date}T00:00:00+07:00`).toISOString(),
        source, recognitionKind: entry.kind,
        ...(entry.paidAt ? { paidAt: entry.paidAt, paidMethod: entry.paidMethod } : {}),
        ...(paymentSource ? { paymentSource } : {}),
        ...(entry.scheduleId ? { allocation: { scheduleId: entry.scheduleId,
          dueDate: schedule.find(item => item.id === entry.scheduleId)?.dueDate ?? null, source: entry.allocationSource ?? null } } : {}) });
    }
    } catch { incomplete = true; }
  }

  for (const purchase of input.backdatedPurchases) {
    if (purchase.storeId !== input.storeId) continue;
    try {
    if (calendarDate(purchase.purchaseDate) > asOf) continue;
    const projected = recognizePurchaseExpenses({ asOf, schedule: [{ id: purchase.id, method: purchase.paymentMethod,
      amountCents: cents(purchase.amount), dueDate: purchase.paymentMethod === "GIRO" ? calendarDate(purchase.dueDate) : null }],
      payments: purchase.payments.map(row => ({ id: row.id, method: purchase.paymentMethod, amountCents: cents(row.amount), paidAt: calendarDate(row.paidAt) })) });
    if (projected.incomplete) {
      incomplete = true;
      continue;
    }
    if (actualCash) {
      for (const payment of purchase.payments) {
        addCash(calendarDate(payment.paidAt), cents(payment.amount), { id: payment.id, label: `Pembayaran ${purchase.reference}` },
          !payment.id.startsWith("giro-due:"));
      }
    }
    for (const entry of projected.rows) {
      if (!entry.date.startsWith(input.month)) continue;
      rows.push({ id: JSON.stringify([purchase.id, entry.kind, entry.scheduleId ?? null, entry.paymentId ?? null]),
        applicantName: "Belanja Terdahulu", category: "SUPPLIES", description: `Belanja terdahulu ${purchase.reference}`,
        amount: entry.amountCents / 100, changeAmount: 0, netAmount: entry.amountCents / 100,
        occurredAt: new Date(`${entry.date}T00:00:00+07:00`).toISOString(), createdAt: purchase.createdAt.toISOString(), updatedAt: purchase.createdAt.toISOString(),
        transactionId: null, attachmentUrl: null, hasMissingCostSnapshot: false,
        recordedBy: { id: purchase.createdById, name: purchase.createdByName ?? "Tidak dicatat" },
        source: { type: "BACKDATED_PURCHASE", id: purchase.id, number: purchase.reference }, recognitionKind: entry.kind,
        ...(entry.paidAt ? { paidAt: entry.paidAt, paidMethod: entry.paidMethod } : {}),
        ...(entry.paymentId ? { paymentSource: { kind: "BACKDATED_PAYMENT", id: entry.paymentId } } : {}),
        ...(entry.scheduleId ? { allocation: { scheduleId: entry.scheduleId,
          dueDate: purchase.paymentMethod === "GIRO" ? calendarDate(purchase.dueDate) : null, source: entry.allocationSource ?? null } } : {}) });
    }
    } catch { incomplete = true; }
  }

  // Aggregate by day and report category: expense-only readers must not receive payable identities.
  const payableGroups = new Map<string, { date: string; category: ManualExpenseReportCategory | null; amountCents: number }>();
  for (const payment of input.manualPayables?.payments ?? []) {
    const key = JSON.stringify([payment.date, payment.category]);
    const group = payableGroups.get(key) ?? { date: payment.date, category: payment.category, amountCents: 0 };
    group.amountCents += payment.amountCents;
    payableGroups.set(key, group);
    addCash(payment.date, payment.amountCents, { id: payment.id, label: "Pembayaran utang pemasok" }, payment.origin !== "AUTO");
  }
  for (const group of payableGroups.values()) {
    const at = new Date(`${group.date}T00:00:00+07:00`).toISOString();
    rows.push({ id: `manual-payable:${group.date}:${group.category ?? "UNASSIGNED"}`, applicantName: "Pembayaran hutang manual",
      category: `report:${group.category ?? "UNASSIGNED"}`, reportCategory: group.category, description: null,
      amount: group.amountCents / 100, changeAmount: 0, netAmount: group.amountCents / 100,
      occurredAt: at, createdAt: at, updatedAt: at, transactionId: null, attachmentUrl: null, hasMissingCostSnapshot: false,
      recordedBy: { id: "", name: "Tidak dicatat" }, source: { type: "MANUAL_PAYABLE" }, recognitionKind: "manual_payable" });
  }
  const transferSegments = new Map(input.manualPayables?.transfers.map(transfer => [transfer.id, transfer.segments]) ?? []);
  for (const row of rows) {
    if (row.source.type !== "MANUAL_TRANSFER_PURCHASE") continue;
    const segments = transferSegments.get(row.id);
    const amounts = new Map<ExpenseCategoryKey, number>();
    for (const segment of segments ?? [{ category: row.reportCategory ?? null, amountCents: Math.round(row.netAmount * 100) }]) {
      const category: ExpenseCategoryKey = `report:${segment.category ?? "UNASSIGNED"}`;
      amounts.set(category, (amounts.get(category) ?? 0) + segment.amountCents);
    }
    row.reportCategories = [...amounts.keys()];
    row.reportCategoryAmounts = Object.fromEntries([...amounts].map(([category, amount]) => [category, amount / 100]));
  }
  for (const { date, total } of input.correctionCash?.outflow ?? []) {
    if (!date.startsWith(input.month) || date > asOf) continue;
    addCash(date, Math.round(total * 100), { id: `correction:${date}`, label: "Koreksi pembayaran pembelian" });
    const occurredAt = new Date(`${date}T00:00:00+07:00`).toISOString();
    rows.push({
      id: `cancelled-purchase-payment:${date}`, applicantName: "Koreksi pembelian", category: "OTHER",
      description: "Pembayaran pembelian yang dibatalkan", amount: total, changeAmount: 0, netAmount: total,
      occurredAt, createdAt: occurredAt, updatedAt: occurredAt, transactionId: null, attachmentUrl: null, hasMissingCostSnapshot: false,
      recordedBy: { id: "", name: "Ringkasan pembayaran" }, source: { type: "CANCELLED_PURCHASE_PAYMENT" },
      recognitionKind: "correctionOutflow",
    });
  }
  rows.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  const days = new Map<string, { total: number; categories: Map<ExpenseCategoryKey, number> }>();
  const categories = new Map<ExpenseCategoryKey, number>();
  const componentCents = { manual: 0, transfer: 0, giroPayment: 0, giroDue: 0, overpayment: 0, manualPayable: 0, correctionOutflow: 0 };
  for (const row of rows) {
    const amount = Math.round(row.netAmount * 100);
    const date = jakartaDate(new Date(row.occurredAt));
    const day = days.get(date) ?? { total: 0, categories: new Map<ExpenseCategoryKey, number>() };
    day.total += amount;
    const segments = row.source.type === "MANUAL_TRANSFER_PURCHASE"
      ? transferSegments.get(row.id) ?? [{ category: row.reportCategory ?? null, amountCents: amount }]
      : [{ category: null, amountCents: amount }];
    for (const segment of segments) {
      const category: ExpenseCategoryKey = row.source.type === "MANUAL_TRANSFER_PURCHASE" ? `report:${segment.category ?? "UNASSIGNED"}` : row.category;
      day.categories.set(category, (day.categories.get(category) ?? 0) + segment.amountCents);
      categories.set(category, (categories.get(category) ?? 0) + segment.amountCents);
    }
    days.set(date, day);
    const component = row.recognitionKind === "giro_payment" ? "giroPayment" : row.recognitionKind === "giro_due" ? "giroDue" : row.recognitionKind === "manual_payable" ? "manualPayable" : row.recognitionKind;
    componentCents[component] += amount;
  }
  const totalCents = rows.reduce((sum, row) => sum + Math.round(row.netAmount * 100), 0);
  return {
    monthlyTotal: incomplete ? null : totalCents / 100, incomplete, entryCount: rows.length, rows,
    daily: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => ({
      date, total: day.total / 100, byCategory: Object.fromEntries([...day.categories].map(([key, value]) => [key, value / 100])),
    })),
    byCategory: [...categories.entries()].map(([category, amount]) => ({ category, total: amount / 100 })).sort((a, b) => b.total - a.total),
    components: { manual: componentCents.manual / 100, transfer: componentCents.transfer / 100,
      giroPayment: componentCents.giroPayment / 100, giroDue: componentCents.giroDue / 100, overpayment: componentCents.overpayment / 100, manualPayable: componentCents.manualPayable / 100 },
    correctionOutflow: componentCents.correctionOutflow / 100,
    ...(actualCash && { actualCash: {
      daily: [...actualCash.amountByDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, total]) => ({ date, total: total / 100 })),
      ...(actualCash.sources && { sources: actualCash.sources.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)) }),
      refunds: (input.correctionCash?.refunds ?? []).filter(row => row.date.startsWith(input.month) && row.date <= asOf),
      incomplete,
      unconfirmedDates: [...actualCash.unconfirmedDates].sort(),
    } }),
  };
}

export async function loadRecognizedExpenses(
  storeId: string,
  month: string,
  now = new Date(),
  includeCorrectionCash = true,
  client?: Prisma.TransactionClient,
  { includeActualCash = false, includeActualCashSources = false }: { includeActualCash?: boolean; includeActualCashSources?: boolean } = {},
): Promise<RecognizedExpenses> {
  if (!storeId) throw new Error("Toko pengguna belum tersedia.");
  const range = buildKeuanganMonthRange(month);
  // Backdated purchase dates are PostgreSQL DATE values, represented at UTC midnight.
  const calendarRange = { gte: new Date(range.start.getTime() + 7 * 60 * 60 * 1000), lt: new Date(range.end.getTime() + 7 * 60 * 60 * 1000) };
  // Keep ambiguous legacy/corrected records for validation; ordinary linked purchases
  // only need their full history when a schedule or payment intersects this month.
  const relevantPurchase: Prisma.GoodsPurchaseWhereInput = { OR: [
    { initialTransferPaidAt: calendarRange },
    { paymentDueDate: calendarRange },
    { payments: { some: { dueDate: calendarRange } } },
    { supplierPayable: { is: { payments: { some: { paidAt: calendarRange } } } } },
    { supplierPayable: { is: { giroHistoryVerifiedAt: null } } },
    { supplierPayable: { is: { storeId: { not: storeId } } } },
    { supplierPayable: { is: null }, OR: [{ paymentMethod: "GIRO" }, { payments: { some: { method: "GIRO" } } }] },
    { paymentMethod: null, payments: { none: {} } },
    { payments: { some: { OR: [{ amount: { lt: 0 } }, { method: "GIRO", dueDate: null }, { method: "TRANSFER", dueDate: { not: null } }] } } },
    { totalAmount: { lt: 0 } }, { initialTransferAmount: { lt: 0 } },
    { shoppingRequest: { is: { corrections: { some: {} } } } },
    { storeId: { not: storeId } },
  ] };
  const purchaseSelect = {
    id: true, storeId: true, number: true, status: true, statusBeforeCancellation: true, totalAmount: true,
    paymentMethod: true, paymentDueDate: true, initialTransferAmount: true, initialTransferPaidAt: true, supplierNameSnapshot: true,
    payments: { select: { id: true, method: true, amount: true, dueDate: true } },
    supplierPayable: { select: { storeId: true, giroHistoryVerifiedAt: true, payments: { select: { id: true, amount: true, paidAt: true, origin: true, recordedMethod: true } },
      creditApplications: { where: { storeId }, select: { id: true, amount: true, appliedAt: true } } } },
    shoppingRequest: { select: { corrections: { where: { storeId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { afterSnapshot: true, allocations: { select: { sourceKind: true, paymentId: true, method: true, amount: true, sourceAmount: true, paidAt: true } } } } } },
  } satisfies Prisma.GoodsPurchaseSelect;
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, "0");
  const read = (tx: Prisma.TransactionClient) => Promise.all([
    tx.expense.findMany({
      where: { storeId, deletedAt: null, backdatedPurchaseDueId: null, backdatedPurchasePaymentId: null,
        OR: [{ occurredAt: { gte: range.start, lt: range.end } },
          { goodsPurchase: { is: relevantPurchase } },
          { goodsPurchaseId: null, shoppingRequestId: { not: null } }] },
      select: { id: true, storeId: true, applicantName: true, category: true, customCategoryId: true, description: true,
        amount: true, changeAmount: true, occurredAt: true, createdAt: true, updatedAt: true, reportCategory: true, transactionId: true, attachmentUrl: true,
        hasMissingCostSnapshot: true, manualPurchasePaymentMethod: true, goodsPurchaseId: true, shoppingRequestId: true,
        recordedBy: { select: { id: true, name: true } }, goodsPurchase: { select: purchaseSelect },
        shoppingRequest: { select: { id: true, number: true, goodsPurchases: { where: { storeId }, select: purchaseSelect } } },
      },
    }),
    tx.backdatedPurchase.findMany({ where: { storeId, cancelledAt: null, OR: [
      { dueDate: calendarRange }, { payments: { some: { paidAt: calendarRange, cancelledAt: null } } },
    ] }, select: { id: true, storeId: true, purchaseDate: true, dueDate: true,
      reference: true, amount: true, paymentMethod: true, createdById: true, createdByName: true, createdAt: true,
      payments: { where: { cancelledAt: null }, select: { id: true, amount: true, paidAt: true } } } }),
    includeCorrectionCash ? loadExpenseCorrectionCash(tx, storeId, month, now) : undefined,
    loadManualPayablePeriod(tx, storeId, `${month}-01`, `${month}-${lastDay}`, now),
  ]);
  const [expenses, backdatedPurchases, correctionCash, manualPayables] = await (client
    ? read(client)
    : db.$transaction(read, { isolationLevel: "RepeatableRead", timeout: 30_000 }));
  return buildRecognizedExpenses({ storeId, month, now, expenses, backdatedPurchases, manualPayables, correctionCash, includeActualCash, includeActualCashSources });
}
