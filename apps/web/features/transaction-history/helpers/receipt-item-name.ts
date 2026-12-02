export function getFinalReceiptDocumentName(item: {
  receiptDocumentName?: string | null;
  documentName?: string | null;
  quotationUnit?: string | null;
}): string | null {
  return item.receiptDocumentName || (item.quotationUnit != null ? item.documentName : null) || null;
}
