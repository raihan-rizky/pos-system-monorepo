
export type InventoryType = "IN" | "OUT" | "ADJUSTMENT";

export type InventoryReason =
  | "SALE"
  | "SALE_RETURN"
  | "RESTOCK"
  | "SUPPLIER_RETURN"
  | "WASTE"
  | "USAGE"
  | "OPNAME"
  | "MANUAL_ADJUSTMENT";

export type WriteDirection = "FORWARD" | "REVERSAL";

const FORWARD_MATRIX: Record<InventoryType, InventoryReason[]> = {
  IN: ["RESTOCK", "SALE_RETURN"],
  OUT: ["SALE", "WASTE", "USAGE", "SUPPLIER_RETURN"],
  ADJUSTMENT: ["OPNAME", "MANUAL_ADJUSTMENT"],
};

const REVERSAL_MATRIX: Record<InventoryType, InventoryReason[]> = {
  IN: ["SALE", "WASTE", "USAGE", "SUPPLIER_RETURN"],
  OUT: ["RESTOCK", "SALE_RETURN"],
  ADJUSTMENT: ["OPNAME", "MANUAL_ADJUSTMENT"],
};

export function assertValidReasonForType(
  type: InventoryType,
  reason: InventoryReason,
  direction: WriteDirection = "FORWARD",
): void {
  const allowed =
    direction === "REVERSAL" ? REVERSAL_MATRIX[type] : FORWARD_MATRIX[type];
  if (!allowed.includes(reason)) {
    throw new Error(
      `reason ${reason} is not valid for type ${type} (direction: ${direction})`,
    );
  }
}
