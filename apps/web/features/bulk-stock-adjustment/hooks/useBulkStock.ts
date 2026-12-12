"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

export type BulkStockReason =
  | "RESTOCK"
  | "SALE_RETURN"
  | "WASTE"
  | "USAGE"
  | "SUPPLIER_RETURN"
  | "OPNAME"
  | "MANUAL_ADJUSTMENT";

interface BulkStockInput {
  productIds: string[];
  type: "IN" | "OUT" | "ADJUSTMENT";
  reason: BulkStockReason;
  quantities: Record<string, number>;
  unitCosts?: Record<string, number | null>;
  supplierId?: string;
  supplierName?: string;
  note: string;
}


async function commitBulkStock(input: BulkStockInput) {
  const res = await fetch("/api/inventory/bulk/commit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.message || "Failed to commit stock update");
  return payload as {
    updatedProductCount: number;
    inventoryLogCount: number;
    batchOperationId: string;
    status: "PENDING" | "COMMITTED";
    pendingApproval: boolean;
    undoAvailable: boolean;
  };
}


export function useBulkStockCommit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: commitBulkStock,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["inventory-logs"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
