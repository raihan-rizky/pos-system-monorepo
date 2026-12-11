import type { MonthlyReview } from "@/features/financial-analysis/monthly-contracts";

export type MonthlyReportAnalysis =
  | { status: "available"; review: MonthlyReview }
  | { status: "missing" | "restricted" | "unavailable" };

export type IncomeGroup = 'CETAK' | 'PLAT' | 'STEMPEL' | 'SPANDUK' | 'ATK' | 'PRINT' | 'UNMAPPED';
export type ExpenseGroup = 'CETAK_PLAT' | 'SPANDUK' | 'ATK' | 'OTHER' | 'SALARY';
export type MonthlyIncome = { id: string; date: string; reference: string; description: string; amounts: Record<IncomeGroup, number>; breakdown?: Array<{ category: string; subcategory: string; amount: number }> };
export type MonthlyExpense = { id: string; date: string; description: string; categoryName?: string | null; amount: number; group: ExpenseGroup; purchase?: { reference: string; method: string | null; dueDate: string | null; supplier: string; manualTransfer?: true; manualTransferDescription?: string } };
export type MonthlyGiroPayment = { id: string; date: string; amount: number; reference: string; supplier: string; group: ExpenseGroup };
export type MonthlyPurchasePayment = MonthlyGiroPayment & { method: 'TRANSFER' | 'GIRO'; recognitionKind?: 'transfer' | 'giro_payment' | 'giro_due' | 'overpayment'; paidAt?: string; manualTransferDescription?: string };
export type MonthlyReceivable = { id: string; date: string; dueDate: string | null; reference: string; description: string; customer: string; amount: number };
export type MonthlySupplierDebt = { id: string; date: string; dueDate: string | null; supplier: string; note: string | null; amount: number };
export type MonthlyFinancialReport = { year: number; month: number; from: string; to: string; basis?: 'keuangan'; income: MonthlyIncome[]; expenses: MonthlyExpense[]; purchaseExpenses?: MonthlyExpense[]; giroPayments?: MonthlyGiroPayment[]; purchasePayments?: MonthlyPurchasePayment[]; cashIncomplete?: boolean; supplierDebtIncomplete?: boolean; receivables: MonthlyReceivable[]; openingInventoryBalance?: number | null; inventoryBalance: number | null; openingInventoryUnvaluedCount?: number | null; inventoryUnvaluedCount?: number | null; supplierDebtBalance: number | null; supplierDebts?: MonthlySupplierDebt[]; warnings: string[]; aiAnalysis?: MonthlyReportAnalysis };
