import type { TransactionActivityEvent } from "../types";

export function receiptActivityTotal(entry: TransactionActivityEvent): string | null {
  const before = entry.receiptTotalBefore;
  const after = entry.receiptTotalAfter;
  if (entry.source !== "receipt_change" || typeof before !== "number" || typeof after !== "number"
    || !Number.isFinite(before) || !Number.isFinite(after)) return null;
  const difference = Math.round((after - before) * 100) / 100;
  if (difference === 0) return "Total tetap";
  return `Total ${difference > 0 ? "naik" : "turun"} Rp ${Math.abs(difference).toLocaleString("id-ID")}`;
}
