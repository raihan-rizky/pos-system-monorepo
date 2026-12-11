import { PRINTING_SUBCATEGORIES, type PrintingReceipt, type PrintingReceiptDocument } from "../../printing-receipts/types";
import type { PrintingReceiptPayment } from "../../printing-receipts/layout";
import { buildPrintingReceiptPresentation } from "../../printing-receipts/presentation";
import type { ReceiptChangeRecord, ReceiptChangeSnapshot } from "../types";
import { compareReceiptSnapshots, type ReceiptDifferenceGroup } from "./receipt-comparison";

export type ReceiptPreviewSide = "before" | "after";
export type ReceiptPreviewVersion = {
  available: boolean;
  format: "regular" | "printing";
  snapshot: ReceiptChangeSnapshot | null;
  issues: string[];
  printing: { receipt: PrintingReceipt; payment: PrintingReceiptPayment; fieldKeys: string[]; fieldValues: Record<string, string>; appendixKeys: string[] } | null;
};
export type ReceiptPreviewChange = {
  id: string;
  groupKey: string;
  title: string;
  fieldKey: string;
  label: string;
  before: string;
  after: string;
  kind: "changed" | "added" | "removed";
  number: number | null;
  derived: boolean;
  beforeTargets: string[];
  afterTargets: string[];
};
export type ReceiptRevisionPreviewModel = {
  revisionId: string;
  versions: Record<ReceiptPreviewSide, ReceiptPreviewVersion>;
  comparisonAvailable: boolean;
  changes: ReceiptPreviewChange[];
  changeCount: number;
  unmappedDocumentChanges: boolean;
};

const documentTextKeys = ["customerName", "customerPhone", "date", "note", "completionDate", "completionTime", "receiver", "setter", "signatory"] as const;
const documentKeys = new Set<string>([...documentTextKeys, "customerId", "title", "columnWidths", "lines"]);
const lineKeys = new Set(["id", "name", "material", "quantity", "price", "stockLink"]);
const financialItemKeys = new Set(["quantity", "unitPrice", "appliedUnitPrice", "originalUnitPrice", "discount", "price"]);
const regularFields: Record<string, ReadonlySet<string>> = {
  transaction: new Set(["invoiceNumber", "invoiceDate", "customerName", "salesName", "status", "note"]),
  payments: new Set(["paymentMethod", "payments", "debtPayments", "amountPaid", "change"]),
  totals: new Set(["subtotal", "discount", "tax", "taxRate", "taxMethod", "total"]),
};
const regularItemFields = new Set(["quantity", "unit", "unitPrice", "discount", "subtotal", "material", "size", "serviceNote"]);
const printingFieldKeys: Record<string, string> = {
  printingNumber: "number", printingDate: "date", printingCustomerName: "customerName", printingCustomerPhone: "customerPhone",
  printingNote: "note", completionDate: "completionDate", completionTime: "completionTime", receiver: "receiver", setter: "setter", signatory: "signatory",
  total: "totals-total", amountPaid: "totals-paid", paymentMethod: "paymentMethod", status: "paymentStatus",
};

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function nullableText(value: unknown) { return value === null || typeof value === "string"; }

function snapshotIssues(value: unknown): string[] {
  if (!object(value)) return ["snapshot"];
  const issues: string[] = [];
  for (const key of ["subtotal", "discount", "tax", "total", "amountPaid", "change"]) if (!finite(value[key])) issues.push(key);
  for (const key of ["invoiceNumber", "customerName", "salesName", "note"]) if (!nullableText(value[key])) issues.push(key);
  for (const key of ["status", "paymentMethod", "taxMethod"]) if (typeof value[key] !== "string") issues.push(key);
  if (typeof value.invoiceDate !== "string" || !Number.isFinite(Date.parse(value.invoiceDate))) issues.push("invoiceDate");
  if (value.taxRate !== null && !finite(value.taxRate)) issues.push("taxRate");
  for (const key of ["payments", "debtPayments"]) {
    if (!Array.isArray(value[key]) || !value[key].every(payment => object(payment) && typeof payment.method === "string" && finite(payment.amount))) issues.push(key);
  }
  if (!Array.isArray(value.items)) issues.push("items");
  else value.items.forEach((item, index) => {
    if (!object(item) || typeof item.productName !== "string" || typeof item.unit !== "string"
      || !["quantity", "unitPrice", "appliedUnitPrice", "discount", "subtotal"].every(key => finite(item[key]))) issues.push(`items.${index}`);
  });
  return issues;
}

function printingIssues(value: unknown): string[] {
  if (!object(value)) return ["printingReceipt"];
  const issues: string[] = [];
  if (!PRINTING_SUBCATEGORIES.some(kind => kind === value.subcategory)) issues.push("printingReceipt.subcategory");
  if (typeof value.number !== "string") issues.push("printingReceipt.number");
  const document = value.document;
  if (!object(document)) return [...issues, "printingReceipt.document"];
  for (const key of documentTextKeys) if (typeof document[key] !== "string") issues.push(`printingReceipt.document.${key}`);
  if (!nullableText(document.customerId)) issues.push("printingReceipt.document.customerId");
  if (document.columnWidths !== undefined && (!Array.isArray(document.columnWidths) || !document.columnWidths.every(finite))) issues.push("printingReceipt.document.columnWidths");
  if (!Array.isArray(document.lines)) issues.push("printingReceipt.document.lines");
  else document.lines.forEach((line, index) => {
    if (!object(line) || !["id", "name", "material"].every(key => typeof line[key] === "string")
      || !(line.quantity === null || finite(line.quantity)) || !(line.price === null || finite(line.price))) issues.push(`printingReceipt.document.lines.${index}`);
  });
  return issues;
}

function buildVersion(revision: ReceiptChangeRecord, side: ReceiptPreviewSide): ReceiptPreviewVersion {
  const snapshot = revision[side];
  const format = snapshot?.printingReceipt ? "printing" : "regular";
  const issues = [...snapshotIssues(snapshot), ...(format === "printing" ? printingIssues(snapshot.printingReceipt) : [])];
  if (issues.length) return { available: false, format, snapshot: null, issues, printing: null };
  if (format === "regular") return { available: true, format, snapshot, issues, printing: null };
  const stored = snapshot.printingReceipt!;
  const document = structuredClone(stored.document) as unknown as PrintingReceiptDocument;
  document.lines = document.lines.map((line, index) => ({ ...line, id: `history-line-${index}` }));
  const receipt: PrintingReceipt = {
    id: `audit:${revision.id}:${side}`, storeId: "", number: stored.number, subcategory: stored.subcategory as PrintingReceipt["subcategory"],
    revision: 1, transactionId: `audit:${revision.id}`, createdAt: revision.createdAt, updatedAt: revision.createdAt, document,
  };
  const payment: PrintingReceiptPayment = { total: snapshot.total, amountPaid: snapshot.amountPaid, status: snapshot.status, paymentMethod: snapshot.paymentMethod, payments: snapshot.payments };
  const presentation = buildPrintingReceiptPresentation(receipt, payment);
  const fields = presentation.pages.flatMap(page => page.fields);
  return { available: true, format, snapshot, issues, printing: {
    receipt, payment, fieldKeys: fields.map(field => field.key), fieldValues: Object.fromEntries(fields.map(field => [field.key, field.value])),
    appendixKeys: [...new Set(presentation.appendixPages.flatMap(page => page.lines.flatMap(line => line.fieldKey ? [line.fieldKey] : [])))],
  } };
}

function targets(group: ReceiptDifferenceGroup, fieldKey: string, version: ReceiptPreviewVersion, opposite: ReceiptPreviewVersion, side: ReceiptPreviewSide): string[] {
  const index = side === "before" ? group.beforeIndex : group.afterIndex;
  if (group.kind === "added" && side === "before" || group.kind === "removed" && side === "after") return [];
  if (version.format === "regular") {
    if (group.category === "items" && index !== undefined) {
      if (group.kind) return [`item:${index}`];
      if (fieldKey === "documentName" || fieldKey === "productName" && !version.snapshot?.items[index]?.documentName) return [`item:${index}:name`];
      return regularItemFields.has(fieldKey) ? [`item:${index}:${fieldKey}`] : [];
    }
    return regularFields[group.key]?.has(fieldKey) ? [`${group.key}:${fieldKey}`] : [];
  }
  const printing = version.printing;
  if (!printing) return [];
  if (group.key.startsWith("printing-line:") && index !== undefined) {
    const prefix = `history-line-${index}-`;
    return printing.fieldKeys.filter(key => group.kind ? key.startsWith(prefix) : key === prefix + fieldKey || key.startsWith(`${prefix}${fieldKey}-fragment-`)).map(key => `printing:${key}`);
  }
  if (group.category === "items" || group.category === "transaction" && fieldKey !== "status") return [];
  let key = printingFieldKeys[fieldKey];
  if (fieldKey === "payments") {
    if (printing.fieldValues.paymentMethod === opposite.printing?.fieldValues.paymentMethod) return [];
    key = "paymentMethod";
  }
  if (fieldKey === "amountPaid" && !printing.fieldKeys.includes(key)) {
    if (printing.fieldValues.paymentStatus === opposite.printing?.fieldValues.paymentStatus) return [];
    key = "paymentStatus";
  }
  if (!key) return [];
  return [
    ...printing.fieldKeys.filter(candidate => candidate === key).map(candidate => `printing:${candidate}`),
    ...printing.appendixKeys.filter(candidate => candidate === key || candidate === `supplemental-${key}`).map(candidate => `printing-appendix:${candidate}`),
  ];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (object(value)) return `{${Object.entries(value).filter(([key]) => key !== "id" && key !== "columnWidths").sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

function extraPrintingData(snapshot: ReceiptChangeSnapshot) {
  const document = snapshot.printingReceipt?.document;
  if (!object(document)) return null;
  const extra = Object.fromEntries(Object.entries(document).filter(([key]) => !documentKeys.has(key)));
  const lines = Array.isArray(document.lines) ? document.lines.flatMap(line => {
    if (!object(line)) return [];
    const fields = Object.fromEntries(Object.entries(line).filter(([key]) => !lineKeys.has(key)));
    return Object.keys(fields).length ? [fields] : [];
  }) : [];
  return Object.keys(extra).length || lines.length ? { extra, lines } : null;
}

export function buildReceiptRevisionPreviewModel(revision: ReceiptChangeRecord): ReceiptRevisionPreviewModel {
  const versions = { before: buildVersion(revision, "before"), after: buildVersion(revision, "after") };
  const comparisonAvailable = versions.before.available && versions.after.available;
  const model: ReceiptRevisionPreviewModel = { revisionId: revision.id, versions, comparisonAvailable, changes: [], changeCount: 0, unmappedDocumentChanges: false };
  if (!comparisonAvailable) return model;
  const groups = compareReceiptSnapshots(revision.before, revision.after).map(group => ({ ...group, fields: group.fields.filter(field => field.key !== "columnWidths" && !(group.category === "printing" && field.key === "id")) })).filter(group => group.kind || group.fields.length);
  const totalHasCause = groups.some(group => (group.category === "items" || group.key.startsWith("printing-line:"))
    ? Boolean(group.kind) || group.fields.some(field => financialItemKeys.has(field.key))
    : group.category === "totals" && group.fields.some(field => ["discount", "tax", "taxRate", "taxMethod"].includes(field.key)));
  for (const group of groups) {
    const fields = group.kind ? [{ key: "presence", label: group.title, before: group.kind === "added" ? "" : group.title, after: group.kind === "removed" ? "" : group.title }] : group.fields;
    for (const field of fields) {
      const derived = !group.kind && (group.category === "totals" && ["total", "subtotal"].includes(field.key) && totalHasCause
        || group.category === "items" && field.key === "subtotal" && group.fields.some(item => financialItemKeys.has(item.key)));
      model.changes.push({
        id: `${group.key}:${field.key}`, groupKey: group.key, title: group.title, fieldKey: field.key, label: field.label, before: field.before, after: field.after,
        kind: group.kind ?? "changed", number: derived ? null : ++model.changeCount, derived,
        beforeTargets: targets(group, field.key, versions.before, versions.after, "before"),
        afterTargets: targets(group, field.key, versions.after, versions.before, "after"),
      });
    }
  }
  model.unmappedDocumentChanges = canonical(extraPrintingData(revision.before)) !== canonical(extraPrintingData(revision.after))
    || !groups.some(group => group.category === "printing") && canonical(revision.before.printingReceipt) !== canonical(revision.after.printingReceipt);
  return model;
}
