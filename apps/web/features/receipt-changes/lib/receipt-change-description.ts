import type { ReceiptChangeSnapshot } from "../types";
import { compareReceiptSnapshots } from "./receipt-comparison";

export const RECEIPT_CHANGE_SECTIONS = ["products", "pricing", "payments", "customer", "note", "tax", "document"] as const;
export type ReceiptChangeSection = (typeof RECEIPT_CHANGE_SECTIONS)[number];
export const RECEIPT_CHANGE_SECTION_LABELS: Record<ReceiptChangeSection, string> = {
  products: "Produk & jumlah", pricing: "Harga & diskon", payments: "Pembayaran",
  customer: "Pelanggan", note: "Catatan", tax: "Pajak", document: "Rincian nota",
};

export function describeReceiptChange(before: ReceiptChangeSnapshot, after: ReceiptChangeSnapshot) {
  const previous = withoutEditorMetadata(before);
  const current = withoutEditorMetadata(after);
  const groups = compareReceiptSnapshots(previous, current);
  const changed = new Set<ReceiptChangeSection>();
  const prices = new Set(["unitPrice", "appliedUnitPrice", "originalUnitPrice", "discount", "price"]);
  let totalChanged = false;
  for (const group of groups) {
    if (group.category === "items") {
      if (group.kind) changed.add("products");
      else for (const field of group.fields) {
        if (prices.has(field.key)) changed.add("pricing");
        else if (field.key !== "subtotal") changed.add("products");
      }
    } else if (group.category === "printing") {
      changed.add("document");
      if (group.key.startsWith("printing-line:")) {
        if (group.kind) changed.add("products");
        else for (const field of group.fields) {
          changed.add(prices.has(field.key) ? "pricing" : "products");
        }
      }
    } else if (group.category === "payments") changed.add("payments");
    else if (group.category === "transaction") {
      for (const field of group.fields) {
        if (field.key === "customerId" || field.key === "customerName") changed.add("customer");
        else if (field.key === "note") changed.add("note");
        else if (field.key === "status") changed.add("payments");
        else changed.add("document");
      }
    } else if (group.category === "totals") {
      for (const field of group.fields) {
        if (field.key === "discount") changed.add("pricing");
        else if (["tax", "taxRate", "taxMethod"].includes(field.key)) changed.add("tax");
        else totalChanged = true;
      }
    }
  }
  if (totalChanged && !["products", "pricing", "tax"].some(key => changed.has(key as ReceiptChangeSection))) {
    changed.add("pricing");
  }
  if (JSON.stringify(previous.printingReceipt) !== JSON.stringify(current.printingReceipt)) changed.add("document");
  if (groups.length && !changed.size) changed.add("document");
  const sections = RECEIPT_CHANGE_SECTIONS.filter(section => changed.has(section));
  return {
    sections,
    summary: sections.map(section => RECEIPT_CHANGE_SECTION_LABELS[section]).join(" · "),
    totalBefore: before.total,
    totalAfter: after.total,
  };
}

// Editor row IDs and column widths are excluded by the audit writer as well.
function withoutEditorMetadata<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutEditorMetadata) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== "id" && key !== "columnWidths")
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, withoutEditorMetadata(item)])) as T;
  }
  return value;
}
