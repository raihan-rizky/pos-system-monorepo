import { Decimal } from "@pos/db/decimal";
import type { ShoppingRequestCorrectionInput } from "../types/shopping-request-correction";

type CostLine = Pick<ShoppingRequestCorrectionInput["items"][number], "clientLineKey" | "orderedQty" | "unitPrice" | "receipts">;
type TotalBasis = "ORDERED" | "RECEIVED";

export function resolveCorrectionPurchaseTotal(
  purchase: { totalAmount: string; totalBasis?: TotalBasis; items: CostLine[] },
  items: CostLine[],
) {
  const costLines = (lines: CostLine[]) => lines.map(line => ({
    key: line.clientLineKey,
    ordered: new Decimal(line.orderedQty),
    received: line.receipts.reduce((sum, receipt) => sum.plus(receipt.receivedQty), new Decimal(0)),
    price: new Decimal(line.unitPrice || "0"),
  }));
  const oldLines = costLines(purchase.items);
  const newLines = costLines(items);
  const costInputs = (lines: typeof oldLines) => lines
    .filter(line => !line.ordered.isZero() || !line.received.isZero())
    .map(line => JSON.stringify([line.key, line.ordered.toString(), line.received.toString(), line.price.toString()]))
    .sort();
  const preservePurchaseTotal = JSON.stringify(costInputs(oldLines)) === JSON.stringify(costInputs(newLines));
  const useReceived = purchase.totalBasis === "RECEIVED" || (!preservePurchaseTotal && (
    purchase.items.some(line => line.receipts.length > 0) || newLines.some(line => line.received.gt(0))
  ));
  const newTotal = preservePurchaseTotal ? purchase.totalAmount : newLines.reduce((sum, line) => {
    const quantity = (useReceived ? line.received : line.ordered).toNumber();
    return sum.plus(line.price.times(String(quantity)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
  }, new Decimal(0)).toFixed(2);
  return { newTotal, preservePurchaseTotal, useReceived };
}
