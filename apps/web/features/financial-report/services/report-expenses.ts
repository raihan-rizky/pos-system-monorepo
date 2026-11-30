import { db } from "@pos/db";
import { expenseCategoryLabel } from "@/features/keuangan/helpers/category-meta";
import type { ExpenseCategoryKey } from "@/features/keuangan/helpers/keuangan-core";
import { loadRecognizedExpenses } from "@/features/keuangan/services/recognized-finance";
import { jakartaToday } from "../helpers/daily-income";
import type { FinancialReportExpenseSummary } from "../helpers/report-core";
import type { ReportEvidenceSink } from "../helpers/report-evidence";

export async function loadReportExpenses(
  storeId: string, from: string, to: string,
  { now = new Date(), onEvidence }: { now?: Date; onEvidence?: ReportEvidenceSink } = {},
): Promise<FinancialReportExpenseSummary> {
  const through = to < jakartaToday(now) ? to : jakartaToday(now);
  if (from > through) return { amount: 0, changeAmount: 0, entryCount: 0, incompleteCount: 0, categories: [] };
  const months: string[] = [];
  const lastMonth = through.slice(0, 7);
  for (const date = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
    date.toISOString().slice(0, 7) <= lastMonth; date.setUTCMonth(date.getUTCMonth() + 1)) {
    months.push(date.toISOString().slice(0, 7));
  }

  return db.$transaction(async tx => {
    const periods = await Promise.all(months.map(month => loadRecognizedExpenses(storeId, month, now, true, tx)));
    const rows = periods.flatMap(period => period.rows)
      .map(row => ({ row, date: jakartaToday(new Date(row.occurredAt)) }))
      .filter(({ date }) => date >= from && date <= through);
    const evidence: Array<{ id: string; date: string; key: ExpenseCategoryKey; amount: number }> = [];
    const categories = new Map<ExpenseCategoryKey, { cents: number; count: number; incompleteCount: number }>();
    for (const { row, date } of rows) {
      const segments = row.reportCategoryAmounts ?? { [row.category]: row.netAmount };
      for (const [key, amount] of Object.entries(segments)) {
        if (amount === undefined) continue;
        const categoryKey = key as ExpenseCategoryKey;
        const category = categories.get(categoryKey) ?? { cents: 0, count: 0, incompleteCount: 0 };
        const cents = Math.round(amount * 100);
        category.cents += cents;
        if (onEvidence) evidence.push({ id: row.id + ":" + key, date, key: categoryKey, amount: cents / 100 });
        category.count++;
        if (row.hasMissingCostSnapshot) category.incompleteCount++;
        categories.set(categoryKey, category);
      }
    }
    const customIds = [...categories.keys()].flatMap(key => key.startsWith("custom:") ? [key.slice(7)] : []);
    const custom = customIds.length ? await tx.customExpenseCategory.findMany({
      where: { storeId, id: { in: customIds } }, select: { id: true, name: true },
    }) : [];
    for (const { key, ...item } of evidence) {
      onEvidence?.("expense", { ...item, label: expenseCategoryLabel(key, custom) });
    }
    return {
      amount: rows.reduce((sum, { row }) => sum + Math.round(row.netAmount * 100), 0) / 100,
      changeAmount: 0,
      entryCount: rows.length,
      incompleteCount: rows.filter(({ row }) => row.hasMissingCostSnapshot).length,
      recognitionIncomplete: periods.some(period => period.incomplete),
      categories: [...categories].map(([key, { cents, ...category }]) => ({
        ...category, label: expenseCategoryLabel(key, custom), amount: cents / 100,
      })).sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, "id")),
    };
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
}
